import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { BlocksDB } from '@girae/database/blocks'
import { EconomyDB } from '@girae/database/economy'
import { AuditDB } from '@girae/database/audit'
import { NotificationsDB } from '@girae/database/notifications'
import { reply } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesIn, repliesFor, type Replies } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { capLines } from '@girae/common/utilities/capLines'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { emitCardsNew, emitDiscoNew } from '../../loaders/hooks'
import { replyUsage } from '../commandText'
import { resolveIdQuantities, splitByOwned } from '../commandArguments'
import { cardItems, discotecaItems, type ItemKind } from '../items'
import { copies } from '../labels'
import { confirmByAuthor, reportTransferFailure } from '../prompts'
import { buildCtx } from '../syntheticCtx'
import { oneItem } from '../users/dm'

type Offer = Map<number, number>
interface Giver { id: number; name: string }

interface DonationKind extends ItemKind {
  // moves everything atomically, and returns what is left to do after both sides were told
  give: (donor: Giver, offer: Offer, recipient: Giver & { platformId: string }, platform: Platform) => Promise<() => Promise<void>>
  // /doacaocancelar reads these back, so their shape can't change
  log: (donorId: number, action: 'doar' | 'doarclc', details: { recipientUserId: number; collectionId?: number }, offer: Offer) => Promise<unknown>
}

export const cardDonation: DonationKind = {
  ...cardItems,
  give: async (donor, offer, recipient, platform) => {
    const cards = [...offer].map(([cardId, count]) => ({ cardId, count }))
    const { crossings } = await CardsDB.executeTrade(donor.id, cards, recipient.id, [], await EconomyDB.getIncomeInflationRate())
    return () => emitCardsNew(recipient.id, recipient.platformId, recipient.name, platform, crossings.filter(c => c.userId === recipient.id))
  },
  log: (donorId, action, { recipientUserId, collectionId }, offer) => AuditDB.log(donorId, `card.${action}`, {
    recipientUserId, ...(collectionId && { subcategoryId: collectionId }), cards: [...offer].map(([cardId, count]) => ({ cardId, count })),
  }),
}

export const discotecaDonation: DonationKind = {
  ...discotecaItems,
  give: async (donor, offer, recipient, platform) => {
    const gains = await DiscotecaDB.executeDonation(donor.id, [...offer].map(([entryId, count]) => ({ entryId, count })), recipient.id)
    return () => emitDiscoNew(recipient.id, recipient.platformId, recipient.name, platform, gains)
  },
  log: (donorId, action, { recipientUserId, collectionId }, offer) => AuditDB.log(donorId, `discoteca.${action}`, {
    recipientUserId, ...(collectionId && { artistId: collectionId }), entries: [...offer].map(([entryId, count]) => ({ entryId, count })),
  }),
}

// the guard rails every donation runs before looking at what is being given. null = already replied, stop.
async function resolveParties(ctx: IncomingCommand, targetPlatformId: string, kind: DonationKind) {
  const { t } = repliesIn(ctx.locale)
  const { platform, author } = ctx.message
  const refuse = async (message: string) => { await reply(ctx, message); return null }
  if (targetPlatformId === author.id) return refuse(t.donate[kind.what].self)

  const donor = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!donor) return null
  if (donor.isBanned) return refuse(t.common.banned)

  const recipient = await UsersDB.getUserByPlatformAccount(platform, targetPlatformId)
  if (!recipient) return refuse(t.common.targetNeverUsed)
  if (recipient.isBanned) return refuse(t.donate.recipientBanned)
  if (await BlocksDB.areBlocked(donor.id, recipient.id)) return refuse(t.common.unreachable)

  return { donor: { id: donor.id, name: donor.displayName }, recipient: { id: recipient.id, name: recipient.displayName, platformId: targetPlatformId } }
}

export const describeAmount = ({ t, pick, num }: Replies, kind: DonationKind, offer: Offer) => {
  const count = [...offer.values()].reduce((a, b) => a + b, 0)
  return fill(pick(t.donate[kind.what].amount, count), { count: num(count) })
}

// what /doarclc, /doarclcdisco and /doarcat empty
interface Source { id: number; name: string; isCategory?: boolean }
const sourceTexts = ({ t }: Replies, kind: DonationKind, from: Source) => from.isCategory ? t.donate.category : t.donate[kind.what]

interface Donation { offer: Offer; list: string; ask: string; collection?: Source }

async function finish(ctx: IncomingCommand, command: string, kind: DonationKind, parties: NonNullable<Awaited<ReturnType<typeof resolveParties>>>, { offer, list, ask, collection }: Donation) {
  const { donor, recipient } = parties
  const say = repliesIn(ctx.locale)
  if (!(await confirmByAuthor(ctx, `${command}:confirm`, { content: ask }))) return
  // blocked while the question waited
  if (await BlocksDB.areBlocked(donor.id, recipient.id)) {
    await reply(ctx, say.t.common.unreachable)
    return
  }

  let announce: Awaited<ReturnType<DonationKind['give']>>
  try {
    announce = await kind.give(donor, offer, recipient, ctx.message.platform)
  } catch (e) {
    if (kind.insufficientUserId(e) !== undefined) await reply(ctx, say.t.donate[kind.what].gone)
    else await reportTransferFailure(ctx, command, e)
    return
  }
  const collectionId = collection?.isCategory ? undefined : collection?.id
  await kind.log(donor.id, collectionId ? 'doarclc' : 'doar', { recipientUserId: recipient.id, collectionId }, offer)

  const { platform, author } = ctx.message
  const theirs = await repliesFor(platform, recipient.platformId)
  const user = mention(platform, author.id, donor.name)
  const amount = describeAmount(theirs, kind, offer)
  const received = collection
    ? fill(sourceTexts(theirs, kind, collection).receivedFrom, { user, collection: escapeMarkdown(collection.name), amount })
    : fill(theirs.t.donate.received, { user, amount })
  await NotificationsDB.add(recipient.id, { kind: 'donation', by: donor.id, count: [...offer.values()].reduce((a, b) => a + b, 0), ...oneItem(kind.what, [...offer.keys()][0]!) })
  await reply(buildCtx(platform, recipient.platformId, recipient.name, recipient.platformId), [received, list].filter(Boolean).join('\n\n'))

  const values = { amount: describeAmount(say, kind, offer), name: escapeMarkdown(recipient.name) }
  await reply(ctx, collection
    ? fill(sourceTexts(say, kind, collection).doneFrom, { ...values, collection: escapeMarkdown(collection.name) })
    : fill(say.t.donate.done, values))
  await announce()
}

// the body of /doar and /doardisco
export async function donateItems(ctx: IncomingCommand, kind: DonationKind, info: { name: string; usage?: string }, target: string, raw: string | undefined) {
  if (!raw) {
    await replyUsage(ctx, info)
    return
  }
  const parties = await resolveParties(ctx, target, kind)
  if (!parties) return
  const say = repliesIn(ctx.locale)
  const texts = say.t.donate[kind.what]
  const name = escapeMarkdown(parties.recipient.name)

  if (raw.trim() === '*') {
    const offer = await kind.allOwned(parties.donor.id)
    if (offer.size === 0) await reply(ctx, texts.empty)
    else await finish(ctx, info.name, kind, parties, { offer, list: '', ask: fill(texts.all, { amount: describeAmount(say, kind, offer), name }) })
    return
  }

  const picked = await resolveIdQuantities(raw, kind.resolve, ctx.locale)
  if (!picked.ok) {
    if (picked.message) await reply(ctx, picked.message)
    else await replyUsage(ctx, info)
    return
  }
  const { enough: offer, missing } = splitByOwned(picked.quantities, await kind.owned(parties.donor.id, [...picked.quantities.keys()]))
  if (offer.size === 0) {
    await reply(ctx, texts.notEnough)
    return
  }

  const items = new Map((await kind.byIds([...offer.keys()])).map(i => [i.id, i]))
  const list = [...offer].map(([id, count]) => `${items.get(id)?.label ?? `\`${id}\``}${copies(count)}`).join('\n')
  const ask = [
    fill(say.t.donate.ask, { amount: describeAmount(say, kind, offer), name }),
    list,
    missing.length > 0 && fill(say.t.common.skippedCopies, { ids: missing.map(id => `\`${id}\``).join(', ') }),
  ].filter(Boolean).join('\n\n')
  await finish(ctx, info.name, kind, parties, { offer, list, ask })
}

// the body of /doarclc, /doarclcdisco and /doarcat. `load` lists what the donor has there
export async function donateCollection(
  ctx: IncomingCommand, kind: DonationKind, info: { name: string }, target: string, collection: Source,
  load: (donorId: number) => Promise<{ id: number; label: string; count: number }[]>,
) {
  const parties = await resolveParties(ctx, target, kind)
  if (!parties) return
  const say = repliesIn(ctx.locale)
  const texts = sourceTexts(say, kind, collection)
  const name = escapeMarkdown(collection.name)

  const owned = (await load(parties.donor.id)).filter(i => i.count > 0)
  if (owned.length === 0) {
    await reply(ctx, fill(texts.noneFrom, { collection: name }))
    return
  }
  const offer: Offer = new Map(owned.map(i => [i.id, i.count]))
  const list = capLines(owned.map(i => `${i.label}${copies(i.count)}`), undefined, ctx.locale)
  const ask = `${fill(texts.askFrom, { collection: name, amount: describeAmount(say, kind, offer), name: escapeMarkdown(parties.recipient.name) })}\n\n${list}`
  await finish(ctx, info.name, kind, parties, { offer, list, ask, collection })
}
