import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply, deleteMsg, recvPrompt } from '@girae/common/dbos/messaging'
import { rawClient } from '@girae/common/queue'
import { UsersDB, type ConnectResult } from '@girae/database/users'
import { MAX_CONNECTED_ACCOUNTS } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { accountLabel } from '../../services/users/accounts'
import { dmCtx } from '../../services/users/dm'
import { acquireWorkflowLock, releaseWorkflowLock } from '../../services/workflowLock'
import { isPrivateLinkChat } from './link'

const CONFIRM_EVENT = 'conectar:confirm'
const REFUSED_TTL_SECONDS = 24 * 60 * 60

export default class ConectarCommand extends Command {
  static override info = {
    name: 'conectar',
    ...commandText('conectar'),
    aliases: ['conect', 'cc', 'conectarconta', 'connect'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'id', type: CommandArgumentType.NUMBER }])
  static override async execute(ctx: IncomingCommand, { id }: { id: number }) {
    const texts = repliesIn(ctx.locale).t.accounts
    const explain = (result: Exclude<ConnectResult, 'ok'>) => reply(ctx, fill(texts.cannot[result], { max: MAX_CONNECTED_ACCOUNTS }))
    if (!isPrivateLinkChat(ctx)) {
      await reply(ctx, texts.onlyPrivate)
      return
    }

    const me = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!me) return
    if (me.id === id) {
      await reply(ctx, texts.self)
      return
    }
    const other = await UsersDB.getUserById(id)
    const dm = other && !other.isBanned ? await dmCtx(id) : undefined
    if (!other || !dm) {
      await reply(ctx, texts.notFound)
      return
    }

    const before = await UsersDB.canConnectAccounts(me.id, id)
    if (before !== 'ok') {
      await explain(before)
      return
    }

    const lock = `connect:asking:${me.id}:${id}`
    const refused = `connect:refused:${me.id}:${id}`
    if (await rawClient.get(refused)) {
      await reply(ctx, texts.refusedBefore)
      return
    }
    if (!(await acquireWorkflowLock(lock, { workflowID: ctx.workflowIDToBeAssigned }))) {
      await reply(ctx, texts.alreadyAsked)
      return
    }

    try {
      const theirs = { ...dm.ctx, workflowIDToBeAssigned: ctx.workflowIDToBeAssigned }
      const askedId = await reply(theirs, {
        content: fill(dm.say.t.accounts.ask, { account: accountLabel(me) }),
        eventName: CONFIRM_EVENT,
        restricted: 'author',
        options: [
          { title: dm.say.t.accounts.accept, data: true, color: 'success' },
          { title: dm.say.t.accounts.refuse, data: false, color: 'danger' },
        ],
      })
      if (!askedId) {
        await reply(ctx, texts.unreachable)
        return
      }
      await reply(ctx, fill(texts.asked, { account: accountLabel(other) }))

      const answer = await recvPrompt<{ value: boolean }>(CONFIRM_EVENT)
      await deleteMsg(theirs, askedId)
      if (!answer) {
        await reply(ctx, fill(texts.expired, { account: accountLabel(other) }))
        return
      }
      if (!answer.value) {
        await rawClient.set(refused, '1', { EX: REFUSED_TTL_SECONDS })
        await reply(theirs, dm.say.t.accounts.youRefused)
        await reply(ctx, fill(texts.refused, { account: accountLabel(other) }))
        return
      }

      const result = await UsersDB.connectAccounts(me.id, id)
      if (result !== 'ok') {
        await reply(theirs, fill(dm.say.t.accounts.cannot[result], { max: MAX_CONNECTED_ACCOUNTS }))
        await explain(result)
        return
      }
      await reply(theirs, fill(dm.say.t.accounts.connected, { account: accountLabel(me) }))
      await reply(ctx, fill(texts.connected, { account: accountLabel(other) }))
    } finally {
      await releaseWorkflowLock(lock, ctx.workflowIDToBeAssigned)
    }
  }
}
