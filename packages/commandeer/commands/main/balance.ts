import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class BalanceCommand extends Command {
  static override info = {
    name: 'balance',
    ...commandText('balance'),
    aliases: ['balanço', 'atm', 'balanco']
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) {
      return
    }

    const cardsCount = await CardsDB.getUserCardsCount(user.id)

    const { t, num } = repliesIn(ctx.locale)
    await reply(ctx, fill(t.money.balance, { name: escapeMarkdown(ctx.message.author.name), coins: num(user.coins), cards: num(cardsCount) }))
  }
}
