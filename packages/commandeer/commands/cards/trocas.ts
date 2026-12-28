import { Command, Page } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { SettingsDB } from '@girae/database/settings'
import { TradeMarketDB } from '@girae/database/tradeMarket'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { appLink, hasApp } from '../../services/botInfo'
import { commandText } from '../../services/commandText'
import { answerOffer, OFFER_PAGE } from '../../services/trade/market'

export default class TrocasCommand extends Command {
  static override info = {
    name: 'trocas',
    ...commandText('trocas'),
    aliases: ['mercado', 'trades'],
  }

  static override async execute(ctx: IncomingCommand) {
    const { t, pick } = repliesIn(ctx.locale)
    const { platform, author } = ctx.message
    const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
    if (!user) return
    if (!await SettingsDB.isTradeMarketEnabled()) {
      await reply(ctx, t.market.closed)
      return
    }
    const count = await TradeMarketDB.countWaiting(user.id)
    const canOpen = hasApp(platform)
    const note = platform !== 'discord' ? '' : canOpen ? t.market.offersByDm : t.market.onTelegram
    await reply(ctx, {
      content: [t.market.intro, count ? fill(pick(t.market.waiting, count), { count }) : '', note].filter(Boolean).join('\n\n'),
      buttons: canOpen ? [{ text: t.market.openApp, url: await appLink(platform, 'trocas') }] : undefined,
    })
  }

  // restricted, so authorId is whoever clicked
  @Page({ name: OFFER_PAGE, restricted: true })
  static async answer(arg: string, _page: number, authorId: string, platform: Platform) {
    const say = await repliesFor(platform, authorId)
    const user = await UsersDB.getUserByPlatformAccount(platform, authorId)
    const [, action, id] = /^([ad])(\d{1,9})$/.exec(arg) ?? []
    return { content: user && action ? await answerOffer(say, user.id, action, Number(id)) : say.t.market.gone, hasNext: false }
  }
}
