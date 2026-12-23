import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class ReceitaCommand extends Command {
  static override info = {
    name: 'receita',
    ...commandText('receita'),
    aliases: ['receitafederal', 'treasury'],
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const state = await EconomyDB.getState()
    const { t, num } = repliesIn(ctx.locale)
    await reply(ctx, fill(t.money.treasury, { total: num(state.treasuryBalance), yours: num(user.treasuryContributed) }))
  }
}
