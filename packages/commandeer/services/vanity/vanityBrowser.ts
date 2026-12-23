import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesIn, type Replies } from '@girae/common/replies'
import { VanitiesDB } from '@girae/database/vanities'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { EMOJI } from '../../constants'
import { applyFilters, buildFilterArg, filterAdviceText, filterButtonsRow, parseFilterArg, type FilterDef } from '@girae/common/utilities/pageFilters'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

const PAGE_SIZE = 20

// for the staff
export const TYPE_LABEL = { background: 'papel de parede', sticker: 'sticker' } as const
export type VanityType = keyof typeof TYPE_LABEL

type StoreItemRow = Awaited<ReturnType<typeof VanitiesDB.listStoreItemsByType>>[number]

function filtersFor(ownedIds: Set<number>): FilterDef<StoreItemRow>[] {
  return [
    { id: '1', emoji: '✅', is: 'owned', match: i => ownedIds.has(i.id) },
    { id: '2', emoji: '🆕', is: 'missing', match: i => !ownedIds.has(i.id) },
  ]
}

export type VanityItem = NonNullable<Awaited<ReturnType<typeof VanitiesDB.getStoreItemById>>>

export async function renderVanityBrowsePage(rawArg: string, page: number, viewerPlatformId: string, platform: Platform, say: Replies) {
  const { t, num, pick, pageOf } = say
  const { active, rest } = parseFilterArg(rawArg)
  const type = rest as VanityType
  const texts = t.store[type]

  const [items, user, inflationRate] = await Promise.all([
    VanitiesDB.listStoreItemsByType(type),
    UsersDB.getUserByPlatformAccount(platform, viewerPlatformId),
    EconomyDB.getInflationRate(),
  ])
  const ownedIds = new Set(user ? await VanitiesDB.getBoughtItemIds(user.id) : [])
  const filters = filtersFor(ownedIds)

  const filtered = applyFilters(items, filters, active)
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const rows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map(i => `${ownedIds.has(i.id) ? '✅' : '💸'} \`${i.id}\`. **${escapeMarkdown(i.title)}** — ${fill(t.store.price, { price: num(Math.round(i.price * inflationRate)) })}`)

  const content = `${texts.title}
${EMOJI.dice} ${fill(pick(t.store.total, items.length), { count: items.length })}
${filterAdviceText(filters, active, filtered.length, texts.many, say)}
${rows.join('\n') || t.store.none}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${texts.howTo}`

  return { content, hasNext: page < totalPages - 1, totalPages, extraRows: [filterButtonsRow(filters, active, type)] }
}

// the body of /bg and /sticker: the store of that type, or one of its items
export async function showVanity(ctx: IncomingCommand, type: VanityType, item?: VanityItem): Promise<void> {
  const { platform, author } = ctx.message
  const say = repliesIn(ctx.locale)
  const { t, num } = say
  if (!item) {
    const arg = buildFilterArg([], type)
    await replyPage(ctx, 'vanities', arg, await renderVanityBrowsePage(arg, 0, author.id, platform, say))
    return
  }

  const [user, price] = await Promise.all([UsersDB.getUserByPlatformAccount(platform, author.id), EconomyDB.applyInflation(item.price)])
  const owned = !!user && await VanitiesDB.hasBought(user.id, item.id)
  await reply(ctx, {
    content: [
      `${type === 'background' ? '🖼️' : '🎟️'} \`${item.id}\`. **${escapeMarkdown(item.title)}**`,
      escapeMarkdown(item.description),
      `💸 ${fill(t.store.price, { price: num(price) })}`,
      ...(owned ? [t.store.owned] : []),
    ].join('\n'),
    photoUrl: item.itemURL,
    buttons: [owned
      ? { text: t.store.equip, quickView: { handler: 'equip', arg: `${item.type}:${item.id}` } }
      : { text: t.store.buy, runCommand: { name: 'comprar', args: [String(item.id)] } }],
  })
}
