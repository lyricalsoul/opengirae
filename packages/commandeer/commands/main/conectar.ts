import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply, deleteMsg, recvPrompt } from '@girae/common/dbos/messaging'
import { maybeStep } from '@girae/common/dbos/maybeStep'
import { rawClient } from '@girae/common/queue'
import type { ConnectAnswer } from '@girae/common/queue/site'
import { NotificationsDB } from '@girae/database/notifications'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB, type ConnectResult } from '@girae/database/users'
import { CONNECT_REQUESTS_PER_DAY, MAX_CONNECTED_ACCOUNTS } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { accountLabel } from '../../services/users/accounts'
import { ANSWERED_EVENT, CONFIRM_EVENT } from '../../services/users/connectAnswer'
import { dmCtx } from '../../services/users/dm'
import { acquireWorkflowLock, releaseWorkflowLock, WORKFLOW_LOCK_TTL_SECONDS } from '../../services/workflowLock'
import { isPrivateLinkChat } from './link'

const DAY_SECONDS = 24 * 60 * 60

// a step, so a replay doesn't count the same request again
const countRequest = maybeStep('conectar.countRequest', async (userId: number): Promise<number> => {
  const key = `connect:requests:${userId}`
  await rawClient.set(key, 0, { NX: true, EX: DAY_SECONDS })
  return rawClient.incr(key)
})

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
    if ((await UsersDB.getMergedAccounts(me.id)).some(a => a.id === id)) {
      await reply(ctx, texts.merged)
      return
    }
    const other = await UsersDB.getUserById(id)
    if (!other || other.isBanned) {
      await reply(ctx, texts.notFound)
      return
    }

    const before = await UsersDB.canConnectAccounts(me.id, id)
    if (before !== 'ok') {
      await explain(before)
      return
    }

    // without a chat with the bot they answer on the site, whenever they open it
    const dm = await dmCtx(id)
    const wait = dm ? WORKFLOW_LOCK_TTL_SECONDS : DAY_SECONDS
    const lock = `connect:asking:${me.id}:${id}`
    const refused = `connect:refused:${me.id}:${id}`
    if (await rawClient.get(refused)) {
      await reply(ctx, texts.refusedBefore)
      return
    }
    if (!(await acquireWorkflowLock(lock, { workflowID: ctx.workflowIDToBeAssigned }, wait))) {
      await reply(ctx, texts.alreadyAsked)
      return
    }

    let noticeId: number | undefined
    const settle = (answer: ConnectAnswer) => DBOS.setEvent(ANSWERED_EVENT, answer)
    try {
      if (await countRequest(me.id) > CONNECT_REQUESTS_PER_DAY) {
        await reply(ctx, fill(texts.tooManyToday, { max: CONNECT_REQUESTS_PER_DAY }))
        return
      }
      noticeId = await NotificationsDB.add(id, { kind: 'connectAsk', by: me.id, workflowId: ctx.workflowIDToBeAssigned, until: await DBOS.now() + wait * 1000 })
      const theirs = dm && { ...dm.ctx, workflowIDToBeAssigned: ctx.workflowIDToBeAssigned }
      const askedId = theirs && await reply(theirs, {
        content: fill(dm.say.t.accounts.ask, { account: accountLabel(me) }) + (await SettingsDB.isPrestigeEnabled() ? `\n\n${dm.say.t.accounts.askPrestige}` : ''),
        eventName: CONFIRM_EVENT,
        restricted: 'author',
        options: [
          { title: dm.say.t.accounts.accept, data: true, color: 'success' },
          { title: dm.say.t.accounts.refuse, data: false, color: 'danger' },
        ],
      })
      if (theirs && !askedId) {
        await reply(ctx, texts.unreachable)
        return
      }
      await reply(ctx, fill(dm ? texts.asked : texts.askedOnSite, { account: accountLabel(other) }))

      const answer = await recvPrompt<{ value: boolean }>(CONFIRM_EVENT, wait)
      if (theirs && askedId) await deleteMsg(theirs, askedId)
      if (!answer) {
        await reply(ctx, fill(texts.expired, { account: accountLabel(other) }))
        return
      }
      if (!answer.value) {
        await rawClient.set(refused, '1', { EX: DAY_SECONDS })
        await settle('refused')
        if (theirs) await reply(theirs, dm.say.t.accounts.youRefused)
        await NotificationsDB.add(me.id, { kind: 'connectRefused', by: id })
        await reply(ctx, fill(texts.refused, { account: accountLabel(other) }))
        return
      }

      const result = await UsersDB.connectAccounts(me.id, id)
      await settle(result)
      if (result !== 'ok') {
        if (theirs) await reply(theirs, fill(dm.say.t.accounts.cannot[result], { max: MAX_CONNECTED_ACCOUNTS }))
        await explain(result)
        return
      }
      if (theirs) await reply(theirs, fill(dm.say.t.accounts.connected, { account: accountLabel(me) }))
      await NotificationsDB.add(me.id, { kind: 'connected', by: id })
      await reply(ctx, fill(texts.connected, { account: accountLabel(other) }))
    } finally {
      if (noticeId) await NotificationsDB.closeQuestion(noticeId)
      await releaseWorkflowLock(lock, ctx.workflowIDToBeAssigned)
    }
  }
}
