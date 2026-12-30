import type { Notice } from '@girae/database/notifications'
import { SettingsDB } from '@girae/database/settings'
import { TradeMarketDB, type Offer } from '@girae/database/tradeMarket'
import type { TradeItem } from '@girae/database/tradeRules'
import { type ButtonSpec, type MessageReply } from '@girae/common/dbos/messaging'
import { generateTradeImage } from '@girae/common/ditto'
import type { Platform } from '@girae/common/commands/types'
import type { Replies } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { DEFAULT_AVATAR_URL } from '@girae/database/constants'
import { emitCardsNew, emitDiscoNew } from '../../loaders/hooks'
import { appLink, hasApp } from '../botInfo'
import { cardItems, discotecaItems, type Item } from '../items'
import { copies } from '../labels'
import { dmUser, hookTarget } from '../users/dm'

export const OFFER_PAGE = 'troca'

type Described = Item & { count: number; square: boolean }
type Viewed = { me: Offer['from']; other: Offer['from']; give: Described[]; receive: Described[] }

async function describe(items: TradeItem[]): Promise<Described[]> {
  const cards = await cardItems.byIds(items.flatMap(i => i.cardId ?? []))
  const entries = await discotecaItems.byIds(items.flatMap(i => i.entryId ?? []))
  return items.flatMap(({ cardId, entryId, count }) => {
    const item = cardId !== null ? cards.find(c => c.id === cardId) : entries.find(e => e.id === entryId)
    return item ? { ...item, count, square: entryId !== null } : []
  })
}

// the same offer as each of the two players sees it
async function viewedBy(userId: number, { from, to }: Offer): Promise<Viewed> {
  const [me, other] = from.id === userId ? [from, to] : [to, from]
  return { me, other, give: await describe(me.items), receive: await describe(other.items) }
}

const inBold = ({ name }: { name: string }) => ({ name: escapeMarkdown(name) })
const list = (items: Described[], between: string) => items.map(i => `${i.label}${copies(i.count)}`).join(between)

function bothSides({ t }: Replies, { give, receive }: Viewed, done = false): string {
  return `${done ? t.market.gave : t.market.give}\n${list(give, '\n')}\n\n${done ? t.market.received : t.market.receive}\n${list(receive, '\n')}`
}

async function tradeImage({ me, other, give, receive }: Viewed): Promise<string | undefined> {
  const side = ({ name, avatarUrl }: Offer['from'], items: Described[]) => {
    const shown = items.filter(i => i.imageUrl)
    return { name, avatarURL: avatarUrl || DEFAULT_AVATAR_URL, cards: shown.map(i => i.imageUrl!), squares: shown.map(i => i.square) }
  }
  return (await generateTradeImage({ user1: side(me, give), user2: side(other, receive), square: [...give, ...receive].every(i => i.square) }))?.url
}

const message = (userId: number, notice: Notice, build: (say: Replies, platform: Platform) => Promise<Exclude<MessageReply, string>>) =>
  dmUser(userId, notice, async (say, platform) => ({ sound: true, ...await build(say, platform) }))

async function sendOffer(offer: Offer): Promise<void> {
  // answered or taken back before the message went out
  if (offer.status !== 'waiting' || offer.expiresAt <= new Date()) return
  const viewed = await viewedBy(offer.to.id, offer)
  const kind = offer.kind === 'match' ? 'match' : offer.isCounter ? 'counter' : 'offer'
  await message(offer.to.id, { kind, offerId: offer.id, by: offer.from.id }, async (say, platform) => {
    const { t } = say
    const title = offer.kind === 'match' ? t.market.matched : offer.isCounter ? t.market.counter : t.market.offer
    const answer = (text: string, action: 'a' | 'd', color: ButtonSpec['color']): ButtonSpec =>
      ({ text, color, page: { handler: OFFER_PAGE, arg: `${action}${offer.id}`, page: 0 } })
    const more: ButtonSpec[] = !hasApp(platform) ? []
      : [{ text: offer.kind === 'match' && offer.givesTroco ? t.market.pickAnother : t.market.counterButton, url: await appLink(platform, `troca_${offer.id}`) }]
    return {
      content: `${fill(title, inBold(viewed.other))}\n\n${bothSides(say, viewed)}`,
      photoUrl: await tradeImage(viewed),
      buttonRows: [[answer(offer.kind === 'match' ? t.market.wantIt : t.trade.accept, 'a', 'success'), answer(t.trade.decline, 'd', 'danger')], more].filter(row => row.length > 0),
    }
  })
}

// whoever pressed the button already saw the answer, so this goes to the other one
async function sendAnswer(offer: Offer): Promise<void> {
  const viewed = await viewedBy(offer.from.id, offer)
  await message(viewed.me.id, { kind: offer.status === 'declined' ? 'declined' : 'accepted', offerId: offer.id, by: viewed.other.id }, async say => {
    const { t } = say
    const { name } = inBold(viewed.other)
    if (offer.status === 'declined') return { content: fill(t.market.declined, { name, given: list(viewed.give, ', '), picked: list(viewed.receive, ', ') }) }
    return { content: `${fill(t.market.accepted, { name })}\n\n${bothSides(say, viewed, true)}` }
  })
  if (offer.gains) await announceGains(offer, offer.gains)
}

// finished collections and personalized cards, for both players
async function announceGains({ from, to }: Offer, gains: NonNullable<Offer['gains']>): Promise<void> {
  for (const { id, name } of [from, to]) {
    const { id: chatId, platform } = await hookTarget(id)
    await emitCardsNew(id, chatId, name, platform, gains.cards.filter(g => g.userId === id))
    await emitDiscoNew(id, chatId, name, platform, gains.entryGains.filter(g => g.userId === id))
  }
}

// the app can't send messages, so offers and answers wait in the database for this
export async function drainTradeOutboxes(limit = 50): Promise<void> {
  if (!await SettingsDB.isTradeMarketEnabled()) return
  await TradeMarketDB.expireOld()
  const { offers, answers } = await TradeMarketDB.getUnsent(limit)
  for (const [what, ids, send] of [['answer', answers, sendAnswer], ['offer', offers, sendOffer]] as const) {
    for (const id of ids) {
      const offer = await TradeMarketDB.claimMessage(id, what) && await TradeMarketDB.getOffer(id)
      if (offer) await send(offer)
    }
  }
}

export async function matchListings(): Promise<void> {
  if (!await SettingsDB.isTradeMarketEnabled()) return
  for (const id of await TradeMarketDB.openListingIds()) {
    // one that fails is tried again tomorrow, and the rest still get theirs
    await TradeMarketDB.createMatches(id).catch(e => console.error(`[trades] could not look for matches for listing ${id}`, e))
  }
}

// what the message turns into after a click. userId is whoever clicked
export async function answerOffer(say: Replies, userId: number, action: string, offerId: number): Promise<string> {
  const { t } = say
  if (!await SettingsDB.isTradeMarketEnabled()) return t.market.closed
  if (action === 'd') {
    if (!await TradeMarketDB.declineOffer(userId, offerId)) return t.market.gone
    return fill(t.market.youDeclined, inBold((await TradeMarketDB.getOffer(offerId))!.from))
  }
  const result = await TradeMarketDB.acceptOffer(userId, offerId)
  if (!result.ok) return { gone: t.market.gone, banned: t.common.banned, unavailable: t.market.unavailable }[result.reason]
  const viewed = await viewedBy(userId, (await TradeMarketDB.getOffer(offerId))!)
  if (result.sent) return `${fill(t.market.sent, inBold(viewed.other))}\n\n${bothSides(say, viewed)}`
  return `${fill(t.market.done, inBold(viewed.other))}\n\n${bothSides(say, viewed, true)}`
}
