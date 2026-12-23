import { Command, CommandArgument, CommandArgumentType, Page } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { UsersDB } from '@girae/database/users'
import { AuctionsDB, computeMinimumBid, type AuctionBidError, type AuctionCreateError } from '@girae/database/auctions'
import { MAX_AUCTIONS_PER_DAY } from '@girae/database/auctionRules'
import { resolveCardByIdOrName } from '../../services/commandArguments'
import { getBotUsername } from '../../services/botInfo'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { EMOJI } from '../../constants'
import { parseFilterArg, buildFilterArg, applyFilters, filterAdviceText, filterButtonsRow, type FilterDef } from '@girae/common/utilities/pageFilters'
import { auctionCard, bidButton, seeButton } from '../../services/auctions/notifications'
import { cardLabel } from '../../services/labels'
import { confirmByAuthor } from '../../services/prompts'
import { commandText, replyUsage } from '../../services/commandText'

const CONFIRM_EVENT = 'leilao:confirm'
const WISH_PAGE_SIZE = 10

type WishRow = Awaited<ReturnType<typeof AuctionsDB.getWatchlist>>[number]

// same dimensions as /clc's FILTERS (cards/clc.ts) - own copy since the row shapes differ.
const WISH_FILTERS: FilterDef<WishRow>[] = [
  { id: '1', emoji: '☀', is: 'owned', match: c => c.ownedCount > 0 },
  { id: '2', emoji: '🌙', is: 'missing', match: c => c.ownedCount === 0 },
  { id: '3', emoji: '🥉', is: 'common', match: c => c.rarityName === 'Comum' },
  { id: '4', emoji: '🥈', is: 'rare', match: c => c.rarityName === 'Raro' },
  { id: '5', emoji: '🥇', is: 'legendary', match: c => c.rarityName === 'Lendário' },
]

async function renderWishPage(rawArg: string, page: number, viewer: { id: number; displayName: string }, say: Replies) {
  const { t, pick, pageOf } = say
  const texts = t.auction.wish
  const { active, rest } = parseFilterArg(rawArg)
  const allRows = await AuctionsDB.getWatchlist(viewer.id)
  const filteredRows = applyFilters(allRows, WISH_FILTERS, active)
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / WISH_PAGE_SIZE))
  const cardLines = filteredRows.slice(page * WISH_PAGE_SIZE, (page + 1) * WISH_PAGE_SIZE)
    .map(c => `${c.categoryEmoji ?? EMOJI.subcategory} ${cardLabel(c)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_`)

  const content = `${fill(texts.title, { id: viewer.id, name: escapeMarkdown(viewer.displayName) })}
${EMOJI.dice} ${fill(pick(texts.total, allRows.length), { count: allRows.length })}
${filterAdviceText(WISH_FILTERS, active, filteredRows.length, 'cards', say)}
${cardLines.join('\n') || texts.empty}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`

  return { content, hasNext: page < totalPages - 1, totalPages, extraRows: [filterButtonsRow(WISH_FILTERS, active, rest)] }
}

function createFailure(reason: AuctionCreateError['reason'], retryAfterMs: number | undefined, { t, pick }: Replies): string {
  const texts = t.auction.create
  switch (reason) {
    case 'auctions_disabled': return t.auction.disabled
    case 'daily_limit': return fill(texts.dailyLimit, { max: MAX_AUCTIONS_PER_DAY })
    case 'rarity_not_configured': return texts.rarityNotReady
    case 'not_owned': return texts.notOwned
    case 'already_active': return texts.alreadyActive
    case 'cooldown': {
      const count = Math.max(1, Math.ceil((retryAfterMs ?? 0) / 60_000))
      return fill(pick(texts.cooldown, count), { count })
    }
  }
}

// the amounts are read again: someone else may have bid while a confirmation was open
async function bidFailure(reason: AuctionBidError['reason'], auctionId: number, { t, num }: Replies): Promise<string> {
  const texts = t.auction.bid
  switch (reason) {
    case 'auctions_disabled': return t.auction.disabled
    case 'not_found': return t.auction.notFound
    case 'not_active':
    case 'expired': return t.auction.notActive
    case 'self_bid': return texts.own
    case 'self_rebid': return texts.dropped
    case 'insufficient_coins': return texts.poor
  }
  const details = await AuctionsDB.getAuction(auctionId)
  if (!details) return t.auction.notFound
  return reason === 'above_cap'
    ? fill(texts.overCap, { amount: num(details.auction.capPrice) })
    : fill(texts.belowMinimum, { amount: num(computeMinimumBid(details.auction)) })
}

type PickedCard = { id: number; name: string; rarityEmoji: string; imageUrl: string | null }

async function pickCard(ctx: IncomingCommand, tokens: string[], action: 'create' | 'wish'): Promise<PickedCard | null> {
  const outcome = tokens.length > 0 ? await resolveCardByIdOrName(tokens.join(' '), ctx.locale) : { ok: false as const, message: undefined }
  if (outcome.ok) return outcome.value as PickedCard
  await reply(ctx, outcome.message ?? usageOf(ctx, action))
  return null
}

const auctionsUrl = async () => `https://t.me/${await getBotUsername()}/leilao`

function usageOf(ctx: IncomingCommand, action: 'create' | 'cancel' | 'bid' | 'wish'): string {
  const { t } = repliesIn(ctx.locale)
  return fill(t.common.usage, { usage: t.auction.usage[action] })
}

export default class LeilaoCommand extends Command {
  static override info = {
    name: 'leilao',
    ...commandText('leilao'),
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'rest', type: CommandArgumentType.STRING, nullable: true, description: 'ID do leilão, ou "criar"/"cancelar"/"lance"/"wish" + argumentos' }])
  static override async execute(ctx: IncomingCommand, args: { rest?: string }) {
    const tokens = (args.rest ?? '').split(/\s+/).filter(Boolean)
    const first = tokens[0]?.toLowerCase()

    if (!first) { await LeilaoCommand.handleLink(ctx); return }
    if (first === 'criar') { await LeilaoCommand.handleCreate(ctx, tokens.slice(1)); return }
    if (first === 'cancelar') { await LeilaoCommand.handleCancel(ctx, tokens[1]); return }
    if (first === 'lance') { await LeilaoCommand.handleBid(ctx, tokens[1], tokens[2]); return }
    if (first === 'wish') { await LeilaoCommand.handleWish(ctx, tokens.slice(1)); return }
    if (/^\d+$/.test(first)) { await LeilaoCommand.handleShow(ctx, parseInt(first, 10)); return }

    await replyUsage(ctx, LeilaoCommand.info)
  }

  private static async handleLink(ctx: IncomingCommand) {
    await reply(ctx, `${EMOJI.auction} ${fill(repliesIn(ctx.locale).t.auction.link, { url: await auctionsUrl() })}`)
  }

  private static async handleCreate(ctx: IncomingCommand, tokens: string[]) {
    const say = repliesIn(ctx.locale)
    const texts = say.t.auction.create
    const picked = await pickCard(ctx, tokens, 'create')
    if (!picked) return
    const card = auctionCard(picked.rarityEmoji, picked.name)
    const photoUrl = picked.imageUrl ?? undefined

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const preview = await AuctionsDB.previewAuctionTerms(picked.id)
    if (!preview) { await reply(ctx, texts.rarityNotReady); return }

    const confirmed = await confirmByAuthor(ctx, CONFIRM_EVENT, {
      content: fill(texts.ask, { card, startingBid: say.num(preview.startingBid), cap: say.num(preview.capPrice), fee: Math.round(preview.saleFeeRate * 100) }),
      photoUrl,
    })
    if (!confirmed) { await reply(ctx, texts.dropped); return }

    const result = await AuctionsDB.createAuction(user.id, picked.id)
    if (!result.ok) {
      await reply(ctx, createFailure(result.reason, 'retryAfterMs' in result ? result.retryAfterMs : undefined, say))
      return
    }
    await reply(ctx, { content: fill(texts.done, { id: result.auction.id, name: escapeMarkdown(user.displayName), card }), photoUrl })
  }

  private static async handleCancel(ctx: IncomingCommand, idRaw?: string) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const { t, num } = repliesIn(ctx.locale)
    const texts = t.auction.cancel

    if (idRaw && !/^\d+$/.test(idRaw)) { await reply(ctx, usageOf(ctx, 'cancel')); return }
    let id = parseInt(idRaw ?? '', 10)
    if (!idRaw) {
      const active = await AuctionsDB.listActiveAuctions({ sellerId: user.id, status: 'active' })
      if (active.total === 0) { await reply(ctx, texts.none); return }
      if (active.total > 1) {
        const list = active.rows.map(r => cardLabel({ id: r.auction.id, name: r.cardName, rarityEmoji: r.rarityEmoji })).join('\n')
        await reply(ctx, fill(texts.which, { list }))
        return
      }
      id = active.rows[0]!.auction.id
    }

    const details = await AuctionsDB.getAuction(id)
    if (!details) { await reply(ctx, t.auction.notFound); return }
    const { auction } = details
    if (auction.sellerId !== user.id) { await reply(ctx, texts.notYours); return }
    if (auction.status !== 'active') { await reply(ctx, t.auction.notActive); return }

    const confirmed = await confirmByAuthor(ctx, CONFIRM_EVENT, {
      content: [
        fill(texts.ask, { id, card: auctionCard(details.rarityEmoji, details.cardName) }),
        ...(auction.currentBid !== null ? [fill(texts.refundNote, { amount: num(auction.currentBid) })] : []),
      ].join('\n\n'),
      yes: texts.yes, no: texts.no, danger: true,
    })
    if (!confirmed) return

    const result = await AuctionsDB.cancelAuction(id, user.id, { asAdmin: false })
    await reply(ctx, result.ok ? fill(texts.done, { id }) : result.reason === 'not_owner' ? texts.notYours : t.auction.notActive)
  }

  private static async handleBid(ctx: IncomingCommand, auctionIdRaw?: string, amountRaw?: string) {
    if (!/^\d+$/.test(auctionIdRaw ?? '')) { await reply(ctx, usageOf(ctx, 'bid')); return }
    const id = parseInt(auctionIdRaw!, 10)
    const say = repliesIn(ctx.locale)
    const { t, num } = say
    const texts = t.auction.bid

    const bidder = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!bidder) return

    const details = await AuctionsDB.getAuction(id)
    if (!details) { await reply(ctx, t.auction.notFound); return }
    const { auction } = details
    if (auction.status !== 'active') { await reply(ctx, t.auction.notActive); return }
    if (auction.sellerId === bidder.id) { await reply(ctx, texts.own); return }

    // click-restriction alone doesn't say who's being asked in a group chat, so name them.
    const user = mention(ctx.message.platform, ctx.message.author.id, bidder.displayName)
    const card = auctionCard(details.rarityEmoji, details.cardName)
    const ask = async (content: string) => {
      const confirmed = await confirmByAuthor(ctx, CONFIRM_EVENT, { content })
      if (!confirmed) await reply(ctx, texts.dropped)
      return confirmed
    }

    // a wrong amount is corrected before the raise prompt, so that one never quotes a bid that can't be placed
    const minimum = computeMinimumBid(auction)
    const asked = amountRaw === undefined ? minimum : /^\d+$/.test(amountRaw) ? parseInt(amountRaw, 10) : NaN
    let amount = asked
    if (asked > auction.capPrice) {
      amount = auction.capPrice
      if (!await ask(fill(texts.aboveCap, { user, amount: num(amount) }))) return
    } else if (!(asked >= minimum) || asked % auction.bidIncrement !== 0) {
      amount = minimum
      if (!await ask(fill(texts.invalid, { user, amount: num(amount) }))) return
    }

    const allowSelfRebid = auction.currentBidderId === bidder.id
    if (allowSelfRebid) {
      if (!await ask(fill(texts.askRaise, { user, amount: num(amount) }))) return
    } else if (amountRaw === undefined) {
      if (!await ask(fill(texts.ask, { user, amount: num(amount), id, card }))) return
    }

    const result = await AuctionsDB.placeBid(id, bidder.id, amount, { allowSelfRebid })
    await reply(ctx, result.ok
      ? fill(result.settled ? texts.capReached : texts.done, { user, amount: num(amount), id, card })
      : await bidFailure(result.reason, id, say))
  }

  private static async handleShow(ctx: IncomingCommand, auctionId: number) {
    const say = repliesIn(ctx.locale)
    const { t, num } = say
    const texts = t.auction.show
    const { platform, author } = ctx.message
    const details = await AuctionsDB.getAuction(auctionId)
    if (!details) { await reply(ctx, t.auction.notFound); return }
    const { auction, cardName, cardImageUrl, rarityEmoji, sellerName, categoryEmoji, subcategoryName } = details

    let topBid: string = texts.noBids
    if (auction.currentBidderId !== null) {
      const [bidder, platformId] = await Promise.all([UsersDB.getUserById(auction.currentBidderId), UsersDB.getPlatformIdForUser(auction.currentBidderId, platform)])
      const name = bidder?.displayName ?? '?'
      topBid = fill(texts.topBid, { id: auction.currentBidderId, name: platformId ? mention(platform, platformId, name) : `**${escapeMarkdown(name)}**` })
    }

    const content = [
      fill(texts.title, { id: auction.id }),
      '',
      cardLabel({ id: auction.cardId, name: cardName, rarityEmoji }),
      `${categoryEmoji} _${escapeMarkdown(subcategoryName)}_`,
      '',
      fill(texts.seller, { name: escapeMarkdown(sellerName) }),
      fill(auction.currentBid !== null ? texts.currentBid : texts.startingBid, { amount: num(auction.currentBid ?? auction.startingBid) }),
      fill(texts.cap, { amount: num(auction.capPrice) }),
      '',
      topBid,
      auction.status === 'active'
        ? fill(texts.timeLeft, { minutes: Math.max(0, Math.round((auction.expiresAt.getTime() - Date.now()) / 60_000)) })
        : fill(texts.status, { status: texts[auction.status] }),
    ].join('\n')

    // no button rather than one that leads to a predictable refusal (no money, own auction).
    const user = auction.status === 'active' ? await UsersDB.getUserByPlatformAccount(platform, author.id) : null
    const canBid = user && user.id !== auction.sellerId && user.coins >= computeMinimumBid(auction)
    await reply(ctx, { content, photoUrl: cardImageUrl ?? undefined, buttons: canBid ? [bidButton(say, auction.id)] : undefined })
  }

  private static async handleWish(ctx: IncomingCommand, tokens: string[]) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const say = repliesIn(ctx.locale)
    const texts = say.t.auction.wish
    if (tokens.length === 0) {
      const arg = buildFilterArg([], '')
      await replyPage(ctx, 'leilaoWish', arg, await renderWishPage(arg, 0, user, say))
      return
    }

    const picked = await pickCard(ctx, tokens, 'wish')
    if (!picked) return
    const card = auctionCard(picked.rarityEmoji, picked.name)

    if (await AuctionsDB.isWatchingCard(user.id, picked.id)) {
      await AuctionsDB.removeWatch(user.id, picked.id)
      await reply(ctx, fill(texts.removed, { card }))
      return
    }

    await AuctionsDB.addWatch(user.id, picked.id)
    const open = await AuctionsDB.getActiveAuctionsForCard(picked.id)
    const added = fill(texts.added, { card })
    if (open.length === 0) await reply(ctx, added)
    else if (open.length > 1) await reply(ctx, `${added}\n\n${fill(texts.manyOpen, { count: open.length, url: await auctionsUrl() })}`)
    else await reply(ctx, { content: `${added}\n\n${texts.oneOpen}`, buttons: [seeButton(say, open[0]!.id), bidButton(say, open[0]!.id)] })
  }

  @Page({ name: 'leilaoWish', restricted: true })
  static async leilaoWishPage(arg: string, page: number, authorId: string, platform: Platform) {
    const viewer = await UsersDB.getUserByPlatformAccount(platform, authorId)
    if (!viewer) return null
    return renderWishPage(arg, page, viewer, await repliesFor(platform, authorId))
  }
}
