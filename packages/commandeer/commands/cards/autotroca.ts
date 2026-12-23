import { Command, QuickView } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { tradableTexts } from '../../services/trade/tradable'
import { commandText } from '../../services/commandText'

export default class AutotrocaCommand extends Command {
  static override info = {
    name: 'autotroca',
    ...commandText('autotroca'),
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const enabled = !user.makeCardsTradeableByDefault
    await UsersDB.setMakeCardsTradeableByDefault(user.id, enabled)
    const texts = tradableTexts(repliesIn(ctx.locale), enabled)
    await reply(ctx, {
      content: texts.newCards,
      buttons: [{ text: texts.markMine, quickView: { handler: 'autotroca-bulk', arg: String(enabled) }, color: 'secondary' }],
    })
  }

  @QuickView({ name: 'autotroca-bulk' })
  static async applyToExistingCards(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const say = await repliesFor(platform, clickerUserId)
    const user = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!user) return say.t.common.error

    const tradable = arg === 'true'
    const count = await CardsDB.setAllUserCardsTradable(user.id, tradable)
    return fill(say.pick(tradableTexts(say, tradable).marked, count), { count: say.num(count) })
  }
}
