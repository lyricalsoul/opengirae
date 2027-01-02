import { maybeTransaction, type DrizzleClient } from "./decorators";
import { cards, categories, subcategories, rarities, cardSubcategories, userCards, cardDrawHistory } from "./schemas/cards";
import { discotecaArtists, discotecaSubcategories, discotecaEntries, discotecaEntrySubcategories } from "./schemas/discoteca";
import { users } from "./schemas/users";
import { eq, and, or, sql, inArray, isNull } from "drizzle-orm";
import { isOffered } from "./eventQueries";
import { eventState } from "./eventRules";
import { CardsDB, type CompletedSubcategory } from "./cards";
import { DISCOTECA_CATEGORY_ID, DISCOTECA_GENRES_ON_DRAW } from "./constants";
import { DiscotecaDB, type EntryGain } from "./discoteca";
import { upgradeEffect } from "./prestigeRules";

export interface SubcategoryForDraw {
  id: number;
  name: string;
  rarityModifier: number;
}

export interface CardForDraw {
  id: number;
  name: string;
  rarityModifier: number;
  rarityWeight: number;
  rarityName: string;
  rarityEmoji: string;
  imageUrl: string | null;
  rank: number;
}

export interface BulkDrawResult {
  card: CardForDraw;
  categoryId: number;
  categoryName: string;
  categoryEmoji: string;
  subcategoryId: number;
  // what is shown next to the name: the main collection of a card, the artist of an album or single
  subcategoryName: string;
  isFromFavorite: boolean;
  // set when it came from the discoteca, whose ids are not card ids
  entryType?: EntryType;
}

// bought with prestige, straight from the player's row
export type DrawUpgrades = Pick<typeof users.$inferSelect, 'legendaryLevel' | 'rareLevel' | 'boostLevel' | 'boostedSubcategoryId'>;

type EntryType = 'album' | 'single';

const countById = (results: BulkDrawResult[]) => {
  const counts = new Map<number, number>();
  for (const r of results) counts.set(r.card.id, (counts.get(r.card.id) ?? 0) + 1);
  return counts;
};

// every genre and entry of these types, for the draws of one batch
async function loadDiscotecaPools(client: DrizzleClient, types: EntryType[]) {
  const rows = await client
    .select({
      genreId: discotecaSubcategories.id,
      genreName: discotecaSubcategories.name,
      genreModifier: discotecaSubcategories.rarityModifier,
      isAlbum: discotecaSubcategories.isAlbum,
      artistName: discotecaArtists.name,
      id: discotecaEntries.id,
      name: discotecaEntries.name,
      rarityModifier: discotecaEntries.rarityModifier,
      rarityWeight: rarities.weight,
      rarityName: rarities.name,
      rarityEmoji: rarities.emoji,
      imageUrl: discotecaEntries.artworkUrl,
      rank: RARITY_RANK_SQL,
    })
    .from(discotecaEntrySubcategories)
    .innerJoin(discotecaSubcategories, eq(discotecaSubcategories.id, discotecaEntrySubcategories.subcategoryId))
    .innerJoin(discotecaEntries, eq(discotecaEntries.id, discotecaEntrySubcategories.entryId))
    .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
    .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
    .where(inArray(discotecaSubcategories.isAlbum, types.map(type => type === 'album')));

  const genres = new Map<number, SubcategoryForDraw & { type: EntryType }>();
  const entries = new Map<number, (CardForDraw & { artistName: string })[]>();
  for (const { genreId, genreName, genreModifier, isAlbum, ...entry } of rows) {
    genres.set(genreId, { id: genreId, name: genreName, rarityModifier: genreModifier, type: isAlbum ? 'album' : 'single' });
    const list = entries.get(genreId);
    if (list) list.push(entry);
    else entries.set(genreId, [entry]);
  }
  return { genres: [...genres.values()], entries };
}

export interface CardCountCrossing {
  cardId: number;
  previousCount: number;
  newCount: number;
  completedSubcategories?: CompletedSubcategory[];
}

const RARITY_RANK_SQL = sql<number>`(SELECT COUNT(*)::int FROM rarities AS r2 WHERE r2.weight > ${rarities.weight})`;

// rounding can leave the sum a hair under the total, and then it's the last one
function pickWeighted(weights: number[], totalWeight: number): number {
  let left = Math.random() * totalWeight;
  const index = weights.findIndex(weight => (left -= weight) <= 0);
  return index === -1 ? weights.length - 1 : index;
}

// what /girar offers after a category is picked. an event fails to come half of the time, and then it's one from each normal category
export type DrawOption = SubcategoryForDraw & { categoryId: number; emoji: string };
export type DrawOptions = { state: 'ok'; missed: boolean; options: DrawOption[] } | { state: 'over'; name: string; emoji: string };

const isNormal = () => and(eq(categories.isHidden, false), isNull(categories.eventStartsAt));

export class GachaLogic {
  private static rollEvent<T extends SubcategoryForDraw>(own: T[], normal: T[][], count: number, luckModifier: number, upgrades?: DrawUpgrades): { missed: boolean; rolled: T[] } {
    const others = () => normal.flatMap(subs => GachaLogic.selectSubcategories(subs, 1, luckModifier, upgrades));
    const missed = own.length === 0 || (normal.length > 0 && Math.random() < 0.5);
    return { missed, rolled: missed ? others() : GachaLogic.selectSubcategories(own, count, luckModifier, upgrades) };
  }

  // the time and the dice are read in here, so a replayed workflow gets the same answer
  static rollOptions = maybeTransaction('rollDrawOptions', async (client, categoryId: number, luckModifier: number, upgrades?: DrawUpgrades): Promise<DrawOptions | undefined> => {
    const [category] = await client.select().from(categories).where(eq(categories.id, categoryId));
    if (!category) return undefined;
    const state = eventState(category);
    if (state && state !== 'active') return { state: 'over', name: category.name, emoji: category.emoji };

    const subs: DrawOption[] = await client
      .select({ id: subcategories.id, name: subcategories.name, rarityModifier: subcategories.rarityModifier, categoryId: categories.id, emoji: categories.emoji })
      .from(subcategories)
      .innerJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(and(isOffered, state ? or(eq(categories.id, categoryId), isNormal()) : eq(categories.id, categoryId),
        // an empty one would only waste the draw
        state ? sql`EXISTS (SELECT 1 FROM card_subcategories cs WHERE cs."subcategoryId" = ${subcategories.id})` : undefined))
      .orderBy(categories.id, subcategories.id);
    if (!state) return { state: 'ok', missed: false, options: GachaLogic.selectSubcategories(subs, category.subcategoriesOnDraw, luckModifier, upgrades) };

    const byCategory = Map.groupBy(subs, s => s.categoryId);
    const own = byCategory.get(categoryId) ?? [];
    byCategory.delete(categoryId);
    const { missed, rolled } = GachaLogic.rollEvent(own, [...byCategory.values()], category.subcategoriesOnDraw, luckModifier, upgrades);
    return { state: 'ok', missed, options: rolled };
  })

  static selectSubcategories<T extends SubcategoryForDraw>(subs: T[], count: number, luckModifier: number, upgrades?: DrawUpgrades): T[] {
    const selected: T[] = [];
    const pool = [...subs];

    while (selected.length < count && pool.length > 0) {
      let totalWeight = 0;
      const weights = pool.map(sub => {
        let weight = sub.rarityModifier;
        if (weight < 100) {
          weight = weight * (luckModifier / 100);
        }
        if (upgrades && sub.id === upgrades.boostedSubcategoryId) weight *= upgradeEffect('boost', upgrades.boostLevel);
        totalWeight += weight;
        return weight;
      });

      selected.push(...pool.splice(pickWeighted(weights, totalWeight), 1));
    }

    return selected;
  }

  static selectCard<T extends CardForDraw>(pool: T[], luckModifier: number, upgrades?: DrawUpgrades): T | undefined {
    if (pool.length === 0) return undefined;

    // dividing by tier size keeps a rarity's total pull-weight fixed regardless of how many cards are catalogued at it.
    const countByRank = new Map<number, number>();
    for (const c of pool) countByRank.set(c.rank, (countByRank.get(c.rank) ?? 0) + 1);

    const byRank = [1, upgradeEffect('rare', upgrades?.rareLevel ?? 0), upgradeEffect('legendary', upgrades?.legendaryLevel ?? 0)];
    let totalWeight = 0;
    const weights = pool.map(card => {
      const tierSize = countByRank.get(card.rank) ?? 1;
      const weight = (card.rarityWeight / tierSize) * (card.rarityModifier / 100) * Math.pow(luckModifier / 100, card.rank) * (byRank[card.rank] ?? 1);
      totalWeight += weight;
      return weight;
    });

    if (totalWeight <= 0) return undefined;

    return pool[pickWeighted(weights, totalWeight)]!;
  }

  // for someone with no account: any normal category, and from there like a draw with no luck of its own. it has to have a picture
  static async rollAnyCard(client: DrizzleClient): Promise<number | undefined> {
    const withPicture = sql`EXISTS (SELECT 1 FROM card_subcategories cs JOIN cards c ON c.id = cs."cardId" WHERE cs."subcategoryId" = ${subcategories.id} AND c."imageUrl" IS NOT NULL)`;
    const subs = await client
      .select({ id: subcategories.id, name: subcategories.name, rarityModifier: subcategories.rarityModifier, categoryId: subcategories.categoryId })
      .from(subcategories)
      .innerJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(and(isOffered, isNormal(), withPicture));
    const byCategory = [...Map.groupBy(subs, s => s.categoryId).values()];
    const [sub] = GachaLogic.selectSubcategories(byCategory[Math.floor(Math.random() * byCategory.length)] ?? [], 1, 100);
    if (!sub) return undefined;
    const pool = (await GachaLogic.cardsForDraw(client, sub.id)).filter(c => c.imageUrl !== null);
    return GachaLogic.selectCard(pool, 100)?.id;
  }

  static getCardsForDraw = maybeTransaction('getCardsForDraw', (client, subcategoryId: number) => GachaLogic.cardsForDraw(client, subcategoryId));

  private static async cardsForDraw(client: DrizzleClient, subcategoryId: number): Promise<CardForDraw[]> {
    return await client
      .select({
        id: cards.id,
        name: cards.name,
        rarityModifier: cards.rarityModifier,
        rarityWeight: rarities.weight,
        rarityName: rarities.name,
        rarityEmoji: rarities.emoji,
        imageUrl: cards.imageUrl,
        rank: RARITY_RANK_SQL,
      })
      .from(cards)
      .innerJoin(cardSubcategories, eq(cardSubcategories.cardId, cards.id))
      .innerJoin(rarities, eq(rarities.id, cards.rarityId))
      .where(eq(cardSubcategories.subcategoryId, subcategoryId));
  }

  static getDiscotecaSubcategoriesForDraw = maybeTransaction('getDiscotecaSubcategoriesForDraw', async (client, isAlbum: boolean): Promise<SubcategoryForDraw[]> => {
    return await client
      .select({
        id: discotecaSubcategories.id,
        name: discotecaSubcategories.name,
        rarityModifier: discotecaSubcategories.rarityModifier,
      })
      .from(discotecaSubcategories)
      .where(and(
        eq(discotecaSubcategories.isAlbum, isAlbum),
        sql`EXISTS (SELECT 1 FROM discoteca_entry_subcategories des WHERE des."subcategoryId" = ${discotecaSubcategories.id})`,
      ));
  })

  static getDiscotecaEntriesForDraw = maybeTransaction('getDiscotecaEntriesForDraw', async (client, subcategoryId: number): Promise<CardForDraw[]> => {
    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        rarityModifier: discotecaEntries.rarityModifier,
        rarityWeight: rarities.weight,
        rarityName: rarities.name,
        rarityEmoji: rarities.emoji,
        imageUrl: discotecaEntries.artworkUrl,
        rank: RARITY_RANK_SQL,
      })
      .from(discotecaEntrySubcategories)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, discotecaEntrySubcategories.entryId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(eq(discotecaEntrySubcategories.subcategoryId, subcategoryId));
  })

  static runBulkDraws = maybeTransaction('runBulkDraws', async (
    client,
    userId: number,
    categoryOrder: number[],
    luckModifier: number,
    incomeInflationRate: number,
    favoriteSubcategoryIds?: Set<number>,
    // what DISCOTECA_CATEGORY_ID in categoryOrder draws from
    discoteca?: { types: EntryType[]; favoriteIds: Set<number> },
  ): Promise<{ draws: BulkDrawResult[]; countsByCard: CardCountCrossing[]; countsByEntry: EntryGain[] }> => {
    const nothing = { draws: [], countsByCard: [], countsByEntry: [] };
    // locked for the whole draw: the girar claim is per chat, so the same user can be drawing in several at once.
    const [drawingUser] = await client
      .select({ usedDraws: users.usedDraws, maxDraws: users.maxDraws, makeCardsTradeableByDefault: users.makeCardsTradeableByDefault,
        legendaryLevel: users.legendaryLevel, rareLevel: users.rareLevel, boostLevel: users.boostLevel, boostedSubcategoryId: users.boostedSubcategoryId })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    if (!drawingUser) return nothing;
    categoryOrder = categoryOrder.slice(0, Math.max(0, drawingUser.maxDraws - drawingUser.usedDraws));

    const distinctCategoryIds = [...new Set(categoryOrder)];
    if (distinctCategoryIds.length === 0) return nothing;
    const discotecaPools = discoteca && distinctCategoryIds.includes(DISCOTECA_CATEGORY_ID) ? await loadDiscotecaPools(client, discoteca.types) : undefined;

    const categoryRows = await client
      .select({ id: categories.id, name: categories.name, emoji: categories.emoji, subcategoriesOnDraw: categories.subcategoriesOnDraw, eventStartsAt: categories.eventStartsAt, isHidden: categories.isHidden })
      .from(categories)
      // when an event doesn't come, the draw is from the normal categories
      .where(or(inArray(categories.id, distinctCategoryIds), and(isNormal(), sql`EXISTS (
        SELECT 1 FROM categories c WHERE c."eventStartsAt" IS NOT NULL AND c.id IN (${sql.join(distinctCategoryIds, sql`, `)}))`)))
      .orderBy(categories.id);
    const categoriesById = new Map(categoryRows.map(c => [c.id, c]));

    const subcategoryRows = await client
      .select({ id: subcategories.id, name: subcategories.name, rarityModifier: subcategories.rarityModifier, categoryId: subcategories.categoryId })
      .from(subcategories)
      .where(and(inArray(subcategories.categoryId, [...distinctCategoryIds, ...categoryRows.map(c => c.id)]), isOffered));
    const subcategoriesByCategory = Map.groupBy(subcategoryRows, s => s.categoryId);

    const allSubcategoryIds = subcategoryRows.map(s => s.id);
    const cardRows = allSubcategoryIds.length === 0 ? [] : await client
      .select({
        subcategoryId: cardSubcategories.subcategoryId,
        id: cards.id,
        name: cards.name,
        rarityModifier: cards.rarityModifier,
        rarityWeight: rarities.weight,
        rarityName: rarities.name,
        rarityEmoji: rarities.emoji,
        imageUrl: cards.imageUrl,
        rank: RARITY_RANK_SQL,
      })
      .from(cardSubcategories)
      .innerJoin(cards, eq(cards.id, cardSubcategories.cardId))
      .innerJoin(rarities, eq(rarities.id, cards.rarityId))
      .where(inArray(cardSubcategories.subcategoryId, allSubcategoryIds));
    const cardPoolBySubcategory = new Map<number, CardForDraw[]>();
    for (const { subcategoryId, ...card } of cardRows) {
      const list = cardPoolBySubcategory.get(subcategoryId) ?? [];
      list.push(card);
      cardPoolBySubcategory.set(subcategoryId, list);
    }

    const withCards = (categoryId: number) => (subcategoriesByCategory.get(categoryId) ?? []).filter(s => cardPoolBySubcategory.has(s.id));
    const normalSubcategories = categoryRows.filter(c => !c.isHidden && !c.eventStartsAt).map(c => withCards(c.id)).filter(subs => subs.length > 0);

    const results: BulkDrawResult[] = [];

    // one of the rolled ones, and a favorite whenever there is one among them
    const choose = <T extends SubcategoryForDraw>(rolled: T[], favorites?: Set<number>) => {
      const favoritesRolled = rolled.filter(s => favorites?.has(s.id));
      const chosen = GachaLogic.selectSubcategories(favoritesRolled.length > 0 ? favoritesRolled : rolled, 1, luckModifier)[0];
      return { chosen, isFromFavorite: favoritesRolled.length > 0 };
    };

    for (const categoryId of categoryOrder) {
      if (categoryId === DISCOTECA_CATEGORY_ID) {
        if (!discoteca || !discotecaPools) continue;
        const rolled = discoteca.types.flatMap(type =>
          GachaLogic.selectSubcategories(discotecaPools.genres.filter(g => g.type === type), DISCOTECA_GENRES_ON_DRAW, luckModifier));
        const { chosen, isFromFavorite } = choose(rolled, discoteca.favoriteIds);
        const entry = chosen && GachaLogic.selectCard(discotecaPools.entries.get(chosen.id)!, luckModifier, drawingUser);
        if (!entry) continue;
        const { artistName, ...card } = entry;
        results.push({
          card, categoryId, categoryName: 'Discoteca', categoryEmoji: chosen.type === 'album' ? '💽' : '🎵',
          subcategoryId: chosen.id, subcategoryName: artistName, isFromFavorite, entryType: chosen.type,
        });
        continue;
      }

      const category = categoriesById.get(categoryId);
      if (!category) continue;

      const subcategoriesForDraw = subcategoriesByCategory.get(categoryId) ?? [];
      if (subcategoriesForDraw.length === 0) continue;

      const rolled = category.eventStartsAt
        ? GachaLogic.rollEvent(withCards(categoryId), normalSubcategories, category.subcategoriesOnDraw, luckModifier, drawingUser).rolled
        : GachaLogic.selectSubcategories(subcategoriesForDraw, category.subcategoriesOnDraw, luckModifier, drawingUser);
      if (rolled.length === 0) continue;

      const { chosen: chosenSubcategory, isFromFavorite } = choose(rolled, favoriteSubcategoryIds);
      if (!chosenSubcategory) continue;

      const cardPool = cardPoolBySubcategory.get(chosenSubcategory.id) ?? [];
      const drawnCard = GachaLogic.selectCard(cardPool, luckModifier, drawingUser);
      if (!drawnCard) continue;

      const { id, name, emoji } = categoriesById.get(chosenSubcategory.categoryId)!;
      results.push({
        card: drawnCard,
        categoryId: id,
        categoryName: name,
        categoryEmoji: emoji,
        subcategoryId: chosenSubcategory.id,
        subcategoryName: chosenSubcategory.name,
        isFromFavorite,
      });
    }

    if (results.length === 0) return nothing;
    await client.update(users).set({ usedDraws: sql`${users.usedDraws} + ${results.length}` }).where(eq(users.id, userId));

    const entryCounts = countById(results.filter(r => r.entryType));
    const countsByEntry = await DiscotecaDB.grantWithClient(client, userId, [...entryCounts].map(([entryId, count]) => ({ entryId, count })));

    const cardResults = results.filter(r => !r.entryType);
    if (cardResults.length === 0) return { draws: results, countsByCard: [], countsByEntry };
    const countByCard = countById(cardResults);
    const drawnCardIds = [...countByCard.keys()];

    // real main subcategory for display
    const mainSubcategoryRows = await client
      .select({ cardId: cardSubcategories.cardId, name: subcategories.name })
      .from(cardSubcategories)
      .innerJoin(subcategories, eq(subcategories.id, cardSubcategories.subcategoryId))
      .where(and(inArray(cardSubcategories.cardId, drawnCardIds), eq(cardSubcategories.isMain, true)));
    const mainSubcategoryNameByCard = new Map(mainSubcategoryRows.map(r => [r.cardId, r.name]));
    for (const r of cardResults) r.subcategoryName = mainSubcategoryNameByCard.get(r.card.id) ?? r.subcategoryName;

    // only applies on insert - onConflictDoUpdate's set doesn't touch tradable, so existing cards keep their flag.
    const defaultTradable = drawingUser.makeCardsTradeableByDefault;

    const updatedCards = await client
      .insert(userCards)
      .values([...countByCard.entries()].map(([cardId, count]) => ({ userId, cardId, count, tradable: defaultTradable })))
      .onConflictDoUpdate({
        target: [userCards.userId, userCards.cardId],
        set: { count: sql`${userCards.count} + excluded.${sql.identifier(userCards.count.name)}` },
      })
      .returning({ cardId: userCards.cardId, count: userCards.count });
    const newCountByCard = new Map(updatedCards.map(r => [r.cardId, r.count]));

    await client.insert(cardDrawHistory).values(
      cardResults.map(r => ({ userId, cardId: r.card.id, categoryId: r.categoryId, subcategoryId: r.subcategoryId }))
    );

    const completionsByCard = await CardsDB.claimCompletionsForCardsGainBatch(client, userId, drawnCardIds, incomeInflationRate);
    const countsByCard: CardCountCrossing[] = [...countByCard.entries()].map(([cardId, drawnCount]) => ({
      cardId,
      previousCount: newCountByCard.get(cardId)! - drawnCount,
      newCount: newCountByCard.get(cardId)!,
      completedSubcategories: completionsByCard.get(cardId) ?? [],
    }))

    return { draws: results, countsByCard, countsByEntry };
  })
}
