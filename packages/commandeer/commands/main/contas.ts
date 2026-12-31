import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { MAX_CONNECTED_ACCOUNTS } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { accountLabel } from '../../services/users/accounts'

export default class ContasCommand extends Command {
  static override info = {
    name: 'contas',
    ...commandText('contas'),
    aliases: ['accounts'],
  }

  static override async execute(ctx: IncomingCommand) {
    const { t, num, pick } = repliesIn(ctx.locale)
    const me = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!me) return

    const accounts = await UsersDB.getConnectedAccounts(me.id)
    const draws = (n: number) => fill(pick(t.accounts.draws, n), { count: num(n) })
    const lines = accounts.map(a => `${a.id === me.id ? '👾' : '👤'} ${accountLabel(a)} (${draws(a.drawsLeft)})`)
    const merged = await UsersDB.getMergedAccounts(me.id)
    const collectable = accounts.some(a => a.id !== me.id && a.drawsLeft > 0)
    await reply(ctx, {
      content: [
        fill(t.accounts.title, { count: accounts.length, max: MAX_CONNECTED_ACCOUNTS }),
        lines.join('\n'),
        accounts.length > 1
          ? fill(t.accounts.total, { draws: draws(accounts.reduce((sum, a) => sum + a.drawsLeft, 0)) })
          : fill(t.accounts.howTo, { id: me.id }),
        ...(merged.length ? [fill(t.accounts.mergedList, { accounts: merged.map(accountLabel).join('\n') })] : []),
      ].join('\n\n'),
      buttons: collectable ? [{ text: t.accounts.collect, runCommand: { name: 'coletar', args: [] } }] : undefined,
    })
  }
}
