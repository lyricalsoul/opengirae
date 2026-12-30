import { CardsDB } from '@girae/database/cards'
import { DISCOTECA_CATEGORY_ID, DISCOTECA_GENRES_ON_DRAW } from '@girae/database/constants'
import { DiscotecaDB } from '@girae/database/discoteca'
import { EconomyDB } from '@girae/database/economy'
import { eventState } from '@girae/database/eventRules'
import { offeredCategories } from '@girae/database/offered'
import { GachaLogic, type CardForDraw, type DrawOption, type DrawUpgrades, type SubcategoryForDraw } from '@girae/database/gacha'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { maybeStep } from '@girae/common/dbos/maybeStep'

// the rules of a draw, for the chats and for the site. nothing in here writes a message

export type Drawer = { id: number; luckModifier: number } & DrawUpgrades
export type Choice = DrawOption & { entryType?: 'album' | 'single' }
export type Rolled =
  | { state: 'ok'; missed: boolean; options: Choice[] }
  | { state: 'over'; name: string; emoji: string }
  | { state: 'none' | 'spent' }

export { offeredCategories }

// the dice are steps, so a replayed workflow gets the same answer
const rollGenres = maybeStep('rollGenres', async (albums: SubcategoryForDraw[], singles: SubcategoryForDraw[], luck: number): Promise<Choice[]> => {
  const some = (pool: SubcategoryForDraw[], entryType: 'album' | 'single', emoji: string) =>
    GachaLogic.selectSubcategories(pool, DISCOTECA_GENRES_ON_DRAW, luck).map(g => ({ ...g, emoji, entryType, categoryId: DISCOTECA_CATEGORY_ID }))
  return [...some(albums, 'album', '💽'), ...some(singles, 'single', '🎵')]
})

const pickOne = maybeStep('pickDrawn', async (pool: CardForDraw[], user: Drawer): Promise<CardForDraw | null> =>
  GachaLogic.selectCard(pool, user.luckModifier, user) ?? null)

// what comes up in a category, and the draw it costs
export async function rollAndSpend(user: Drawer, categoryId: number): Promise<Rolled> {
  const rolled = categoryId === DISCOTECA_CATEGORY_ID
    ? { state: 'ok' as const, missed: false, options: await rollGenres(await GachaLogic.getDiscotecaSubcategoriesForDraw(true), await GachaLogic.getDiscotecaSubcategoriesForDraw(false), user.luckModifier) }
    : await GachaLogic.rollOptions(categoryId, user.luckModifier, user)
  if (rolled?.state === 'over') return rolled
  if (!rolled || rolled.options.length === 0) return { state: 'none' }
  // spent before the options are shown, so an expired prompt can't be used to reroll
  return await UsersDB.consumeDraw(user.id) ? rolled : { state: 'spent' }
}

export async function drawCard(user: Drawer, choice: Choice) {
  const card = await pickOne(await GachaLogic.getCardsForDraw(choice.id), user)
  if (!card) return null
  const gain = await CardsDB.addUserCard(user.id, card.id, await EconomyDB.getIncomeInflationRate())
  await CardsDB.addCardDrawHistory(user.id, card.id, choice.categoryId, choice.id)
  const details = await CardsDB.getCardWithDetails(card.id)
  const tags = await CardsDB.getSecondarySubcategoryNames(card.id)
  return { card, details, tags, count: gain?.count ?? 1, previousCount: gain?.previousCount ?? 0, completed: gain?.completedSubcategories ?? [] }
}

export async function drawEntry(user: Drawer, genreId: number) {
  const entry = await pickOne(await GachaLogic.getDiscotecaEntriesForDraw(genreId), user)
  if (!entry) return null
  const gain = await DiscotecaDB.addUserDiscoteca(user.id, entry.id)
  return { entry, gain, details: await DiscotecaDB.getEntryWithDetails(entry.id) }
}

export type EntryType = 'album' | 'single'
export type BatchWhere = 'favorites' | 'any' | { categoryId: number } | { types: EntryType[] }
type Batch = { categoryIds: number[]; goals: Set<number>; types: EntryType[]; genres: Set<number> }

const isOver = (category: Parameters<typeof eventState>[0]) => !['active', undefined].includes(eventState(category))

// where many draws at once would go. nothing is spent yet
export async function planBatch(userId: number, where: BatchWhere): Promise<
  | ({ state: 'ok' } & Batch)
  | { state: 'over'; name: string; emoji: string }
  | { state: 'unavailable' | 'noFavorites' | 'favoritesUnavailable' }
> {
  const [goals, genres, discoteca, categories] = await Promise.all([
    CardsDB.getGoalSubcategoryIdsForUser(userId), DiscotecaDB.getGoalIds(userId), SettingsDB.isDiscotecaEnabled(), CardsDB.getCategories(),
  ])
  const to = (categoryIds: number[], types: EntryType[] = ['album', 'single']) =>
    ({ state: 'ok' as const, categoryIds, types, goals: new Set(goals.map(g => g.subcategoryId)), genres: new Set(genres) })

  if (typeof where === 'object') {
    if ('types' in where || where.categoryId === DISCOTECA_CATEGORY_ID) {
      return discoteca ? to([DISCOTECA_CATEGORY_ID], 'types' in where ? where.types : undefined) : { state: 'unavailable' }
    }
    const category = categories.find(c => c.id === where.categoryId)
    if (!category || category.isHidden) return { state: 'unavailable' }
    return isOver(category) ? { state: 'over', name: category.name, emoji: category.emoji } : to([category.id])
  }

  if (where === 'any') {
    const ids = categories.filter(c => !c.isHidden && !c.eventStartsAt).map(c => c.id)
    return ids.length > 0 ? to(ids) : { state: 'unavailable' }
  }

  const closed = new Set(categories.filter(c => c.isHidden || isOver(c)).map(c => c.id))
  const ids = [...new Set(goals.map(g => g.categoryId))].filter(id => !closed.has(id))
  if (discoteca && genres.length > 0) ids.push(DISCOTECA_CATEGORY_ID)
  if (ids.length > 0) return to(ids)
  return { state: goals.length + genres.length > 0 ? 'favoritesUnavailable' : 'noFavorites' }
}

export async function runBatch(user: { id: number; luckModifier: number }, quantity: number, { categoryIds, goals, types, genres }: Batch) {
  const order = Array.from({ length: quantity }, (_, i) => categoryIds[i % categoryIds.length]!)
  return GachaLogic.runBulkDraws(user.id, order, user.luckModifier, await EconomyDB.getIncomeInflationRate(), goals, { types, favoriteIds: genres })
}
