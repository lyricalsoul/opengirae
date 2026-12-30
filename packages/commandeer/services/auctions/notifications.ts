import { AuctionsDB, type Auction } from '@girae/database/auctions'
import { CardsDB } from '@girae/database/cards'
import type { ButtonSpec } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import type { Replies } from '@girae/common/replies'
import { dmUser } from '../users/dm'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

export const seeButton = ({ t }: Replies, auctionId: number): ButtonSpec => ({ text: t.auction.see, runCommand: { name: 'leilao', args: [String(auctionId)] } })
export const bidButton = ({ t }: Replies, auctionId: number): ButtonSpec => ({ text: t.auction.placeBid, runCommand: { name: 'leilao', args: ['lance', String(auctionId)] } })

export const auctionCard = (emoji: string, name: string) => `${emoji} **${escapeMarkdown(name)}**`

// drains the outbid-notification outbox (auctionBids.notifiedAt) - a bid can be triggered from the website's tRPC layer, which has no messaging access, so this can't be inline in placeBid.
export async function sendOutbidNotifications(limit = 50): Promise<void> {
  const pending = await AuctionsDB.listUnnotifiedBids(limit)
  for (const bid of pending) {
    const details = await AuctionsDB.getAuction(bid.auctionId)
    // nothing to render (card/auction gone) - mark it anyway or it is re-read every minute forever
    if (details) {
      await dmUser(bid.bidderId, 'saved', say => ({
        content: fill(say.t.auction.dm.outbid, {
          id: bid.auctionId, amount: say.num(bid.amount), current: say.num(details.auction.currentBid ?? 0), card: auctionCard(details.rarityEmoji, details.cardName),
        }),
        buttons: details.auction.status === 'active' ? [seeButton(say, bid.auctionId), bidButton(say, bid.auctionId)] : undefined,
      }))
    }
    await AuctionsDB.markBidNotified(bid.id)
  }
}

async function describeResolution(auction: Auction, card: string): Promise<void> {
  const { id, sellerId, currentBidderId, currentBid, saleFeePaid } = auction
  const about = { auctionId: id, cardId: auction.cardId }

  if (auction.status === 'sold') {
    await dmUser(sellerId, { kind: 'sold', ...about, amount: currentBid!, fee: saleFeePaid ?? 0 }, ({ t, num }) => [
      fill(t.auction.dm.sold, { id, card, amount: num(currentBid!) }),
      saleFeePaid ? fill(t.auction.dm.fee, { fee: num(saleFeePaid), payout: num(currentBid! - saleFeePaid) }) : '',
    ].filter(Boolean).join('\n'))
    if (currentBidderId !== null) await dmUser(currentBidderId, { kind: 'won', ...about }, ({ t }) => fill(t.auction.dm.won, { id, card }))
  } else if (auction.status === 'expired') {
    await dmUser(sellerId, { kind: 'auctionExpired', ...about }, ({ t }) => fill(t.auction.dm.expired, { id, card }))
  } else if (auction.status === 'cancelled') {
    await dmUser(sellerId, { kind: 'auctionCancelled', ...about }, ({ t }) => fill(t.auction.dm.cancelled, { id, card }))
    if (currentBidderId !== null) await dmUser(currentBidderId, { kind: 'bidReturned', ...about, amount: currentBid! }, ({ t }) => fill(t.auction.dm.bidReturned, { id, card }))
  }
}

// drains the sold/expired/cancelled notification outbox (auctions.resolutionNotifiedAt) - same reasoning as sendOutbidNotifications.
export async function sendResolutionNotifications(limit = 50): Promise<void> {
  const pending = await AuctionsDB.listUnnotifiedResolutions(limit)
  for (const auction of pending) {
    const card = await CardsDB.getCardWithDetails(auction.cardId)
    if (card) await describeResolution(auction, auctionCard(card.rarityEmoji, card.name))
    await AuctionsDB.markResolutionNotified(auction.id)
  }
}

// drains the /leilao wish outbox (auctionWatchNotifications.notifiedAt) - same reasoning as sendOutbidNotifications.
export async function sendAuctionWatchNotifications(limit = 50): Promise<void> {
  const pending = await AuctionsDB.listUnnotifiedWatchAlerts(limit)
  for (const alert of pending) {
    const details = await AuctionsDB.getAuction(alert.auctionId)
    if (details) {
      await dmUser(alert.userId, { kind: 'watched', auctionId: alert.auctionId, cardId: details.auction.cardId, by: details.auction.sellerId }, say => ({
        content: fill(say.t.auction.dm.watched, { seller: `**${escapeMarkdown(details.sellerName)}**`, card: auctionCard(details.rarityEmoji, details.cardName) }),
        buttons: [seeButton(say, alert.auctionId), bidButton(say, alert.auctionId)],
      }))
    }
    await AuctionsDB.markWatchAlertNotified(alert.id)
  }
}

// every outbox runAuctionSweep drains each tick - one entry point so a dropped drain (d3e05ec lost the watch one) is caught by a test instead of silently disabling a feature.
export async function drainAuctionOutboxes(): Promise<void> {
  await sendOutbidNotifications()
  await sendResolutionNotifications()
  await sendAuctionWatchNotifications()
}
