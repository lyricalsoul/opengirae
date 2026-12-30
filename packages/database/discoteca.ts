import { maybeTransaction } from "./decorators";
import type { DrizzleClient } from "./decorators";
import {
  discotecaGenres,
  discotecaGenreAliases,
  discotecaSubcategories,
  discotecaEntries,
  discotecaEntrySubcategories,
  discotecaPreviewCache,
  discotecaArtists,
  discotecaArtistAppleIds,
  discotecaAlbumTracks,
  userDiscoteca,
  discotecaWishlist,
  discotecaGenreGoals,
} from "./schemas/discoteca";
import { users, userProfiles } from "./schemas/users";
import { cards, categories, subcategories, cardSubcategories, rarities } from "./schemas/cards";
import { eq, and, or, sql, desc, gt, gte, lt, isNull, inArray, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { calculateCardDiscardReward } from "./constants";
import { EconomyDB } from "./economy";
import { saveOrder } from "./saveOrder";
import { cativeiroCounts, customizedWith, type CustomizationFilter } from "./cativeiro";

// the copies an entry needs before its owner can customize it
const cativeiroThreshold = (entryId: number) =>
  sql`(SELECT ${rarities.cativeiroThreshold} FROM ${discotecaEntries} INNER JOIN ${rarities} ON ${rarities.id} = ${discotecaEntries.rarityId} WHERE ${discotecaEntries.id} = ${entryId})`;
const keepIfEnough = (column: AnyPgColumn, entryId: number, lost: number) =>
  sql`CASE WHEN ${userDiscoteca.count} - ${lost} >= ${cativeiroThreshold(entryId)} THEN ${column} END`;

// where the expression must match the trgm indexes on both names
const nameMatches = (query: string) => or(
  sql`immutable_unaccent(${discotecaEntries.name}) ilike immutable_unaccent(${'%' + query + '%'})`,
  sql`immutable_unaccent(${discotecaArtists.name}) ilike immutable_unaccent(${'%' + query + '%'})`,
);

// needs the artist, the rarity and the player's user_discoteca joined
const entryRow = {
  id: discotecaEntries.id,
  name: discotecaEntries.name,
  type: discotecaEntries.type,
  appleMusicId: discotecaEntries.appleMusicId,
  artistName: discotecaArtists.name,
  // a list shows still pictures, so a video keeps the original cover
  imageUrl: sql<string | null>`CASE WHEN ${userDiscoteca.customMediaType} = 'photo' THEN ${userDiscoteca.customMediaUrl} ELSE ${discotecaEntries.artworkUrl} END`,
  categoryEmoji: categories.emoji,
  rarityName: rarities.name,
  rarityEmoji: rarities.emoji,
  ownedCount: sql<number>`coalesce(${userDiscoteca.count}, 0)::int`,
  tradable: sql<boolean>`coalesce(${userDiscoteca.tradable}, false)`,
  customEmoji: userDiscoteca.customEmoji,
};

export interface EntryFilters { ownedFilter?: 'owned' | 'missing'; rarityNames?: string[]; query?: string; ownedFirst?: boolean }

export interface EntryGain { entryId: number; previousCount: number; newCount: number }

export class InsufficientDiscotecaEntryError extends Error {
  constructor(public userId: number, public entryId: number) {
    super(`user ${userId} does not have enough copies of discoteca entry ${entryId}`);
  }
}

export interface CreateDiscotecaEntryData {
  name: string;
  artistId: number;
  appleMusicId: string;
  type: 'single' | 'album';
  rarityId: number;
  artworkUrl?: string;
  animatedArtworkUrl?: string;
  releaseDate?: Date;
  previewUrl?: string;
  appleMusicUrl?: string;
  albumAppleMusicId?: string;
  albumId?: number;
}

export class DiscotecaDB {
  static createGenre = maybeTransaction('createGenre', async (client, name: string) => {
    return await client.insert(discotecaGenres).values({ name }).returning().then(a => a?.[0]);
  })

  static getGenre = maybeTransaction('getGenre', async (client, id: number) => {
    return await client.select().from(discotecaGenres).where(eq(discotecaGenres.id, id)).limit(1).then(a => a?.[0]);
  })

  static getGenreByName = maybeTransaction('getGenreByName', async (client, name: string) => {
    return await client.select().from(discotecaGenres).where(eq(discotecaGenres.name, name)).limit(1).then(a => a?.[0]);
  })

  static getGenres = maybeTransaction('getGenres', async (client) => {
    return await client.select().from(discotecaGenres);
  })

  static setGenreImage = maybeTransaction('setGenreImage', async (client, genreId: number, imageUrl: string) => {
    await client.update(discotecaGenres).set({ imageUrl }).where(eq(discotecaGenres.id, genreId));
  })

  static upsertGenreAlias = maybeTransaction('upsertGenreAlias', async (client, alias: string, genreId: number) => {
    const normalized = alias.trim().toLowerCase();
    return await client
      .insert(discotecaGenreAliases)
      .values({ alias: normalized, genreId })
      .onConflictDoUpdate({ target: discotecaGenreAliases.alias, set: { genreId } })
      .returning()
      .then(a => a?.[0]);
  })

  static createSubcategory = maybeTransaction('createSubcategory', async (client, genreId: number, name: string, emoji: string, isAlbum: boolean) => {
    return await client.insert(discotecaSubcategories).values({ genreId, name, emoji, isAlbum }).returning().then(a => a?.[0]);
  })

  static setSubcategoryImage = maybeTransaction('setSubcategoryImage', async (client, subcategoryId: number, imageUrl: string) => {
    await client.update(discotecaSubcategories).set({ imageUrl }).where(eq(discotecaSubcategories.id, subcategoryId));
  })

  static getSubcategory = maybeTransaction('getSubcategory', async (client, id: number) => {
    return await client.select().from(discotecaSubcategories).where(eq(discotecaSubcategories.id, id)).limit(1).then(a => a?.[0]);
  })

  static getSubcategories = maybeTransaction('getSubcategories', async (client) => {
    return await client.select().from(discotecaSubcategories);
  })

  static getSubcategoriesByIds = maybeTransaction('getDiscotecaSubcategoriesByIds', async (client, ids: number[]) => {
    if (ids.length === 0) return [];
    return await client.select().from(discotecaSubcategories).where(inArray(discotecaSubcategories.id, ids));
  })

  static addToGoals = maybeTransaction('addToGenreGoals', async (client, userId: number, subcategoryIds: number | number[]) => {
    const ids = [subcategoryIds].flat();
    if (ids.length > 0) await client.insert(discotecaGenreGoals).values(ids.map(subcategoryId => ({ userId, subcategoryId }))).onConflictDoNothing();
  })

  static removeFromGoals = maybeTransaction('removeFromGenreGoals', async (client, userId: number, subcategoryIds: number | number[]) => {
    const ids = [subcategoryIds].flat();
    if (ids.length > 0) await client.delete(discotecaGenreGoals).where(and(eq(discotecaGenreGoals.userId, userId), inArray(discotecaGenreGoals.subcategoryId, ids)));
  })

  static getGoalIds = maybeTransaction('getGenreGoalIds', async (client, userId: number) => {
    const rows = await client.select({ id: discotecaGenreGoals.subcategoryId }).from(discotecaGenreGoals).where(eq(discotecaGenreGoals.userId, userId));
    return rows.map(r => r.id);
  })

  static getGoals = maybeTransaction('getGenreGoals', async (client, userId: number, { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {}) => {
    const [rows, total] = await Promise.all([
      client
        .select({ id: discotecaSubcategories.id, name: discotecaSubcategories.name, emoji: discotecaSubcategories.emoji, imageUrl: discotecaSubcategories.imageUrl })
        .from(discotecaGenreGoals)
        .innerJoin(discotecaSubcategories, eq(discotecaSubcategories.id, discotecaGenreGoals.subcategoryId))
        .where(eq(discotecaGenreGoals.userId, userId))
        .orderBy(discotecaGenreGoals.createdAt, discotecaSubcategories.id)
        .limit(limit)
        .offset(offset),
      client.select({ total: sql<number>`count(*)::int` }).from(discotecaGenreGoals).where(eq(discotecaGenreGoals.userId, userId)).then(r => r[0]?.total ?? 0),
    ]);
    return { rows, total };
  })

  static getSubcategoryByName = maybeTransaction('getSubcategoryByName', async (client, name: string) => {
    return await client.select().from(discotecaSubcategories).where(eq(discotecaSubcategories.name, name)).limit(1).then(a => a?.[0]);
  })

  // one alias covers both variants - it maps to the genre, then isAlbum picks the subcategory
  static resolveGenresByAliases = maybeTransaction('resolveGenresByAliases', async (client, rawStrings: string[], isAlbum: boolean) => {
    const resolved: { id: number; name: string }[] = [];
    const unmapped: string[] = [];

    for (const raw of rawStrings) {
      const normalized = raw.trim().toLowerCase();
      const [viaAlias] = await client
        .select({ id: discotecaSubcategories.id, name: discotecaSubcategories.name })
        .from(discotecaGenreAliases)
        .innerJoin(discotecaSubcategories, and(eq(discotecaSubcategories.genreId, discotecaGenreAliases.genreId), eq(discotecaSubcategories.isAlbum, isAlbum)))
        .where(eq(discotecaGenreAliases.alias, normalized))
        .limit(1);

      if (viaAlias) { resolved.push(viaAlias); continue; }

      // no alias needed when the raw string already matches the canonical genre name
      const [viaGenreName] = await client
        .select({ id: discotecaSubcategories.id, name: discotecaSubcategories.name })
        .from(discotecaGenres)
        .innerJoin(discotecaSubcategories, and(eq(discotecaSubcategories.genreId, discotecaGenres.id), eq(discotecaSubcategories.isAlbum, isAlbum)))
        .where(sql`lower(${discotecaGenres.name}) = ${normalized}`)
        .limit(1);

      if (viaGenreName) resolved.push(viaGenreName);
      else unmapped.push(raw);
    }

    return { resolved, unmapped };
  })

  static createEntry = maybeTransaction('createEntry', async (client, data: CreateDiscotecaEntryData) => {
    return await client.insert(discotecaEntries).values(data).returning().then(a => a?.[0]);
  })

  static getEntry = maybeTransaction('getEntry', async (client, id: number) => {
    return await client.select().from(discotecaEntries).where(eq(discotecaEntries.id, id)).limit(1).then(a => a?.[0]);
  })

  static getEntryWithDetails = maybeTransaction('getEntryWithDetails', async (client, id: number) => {
    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        type: discotecaEntries.type,
        albumId: discotecaEntries.albumId,
        artworkUrl: discotecaEntries.artworkUrl,
        animatedArtworkUrl: discotecaEntries.animatedArtworkUrl,
        previewUrl: discotecaEntries.previewUrl,
        telegramFileId: discotecaEntries.telegramFileId,
        appleMusicId: discotecaEntries.appleMusicId,
        telegramFileUniqueId: discotecaEntries.telegramFileUniqueId,
        appleMusicUrl: discotecaEntries.appleMusicUrl,
        artistId: discotecaArtists.id,
        artistName: discotecaArtists.name,
        rarityEmoji: rarities.emoji,
        rarityName: rarities.name,
        cativeiroThreshold: rarities.cativeiroThreshold,
      })
      .from(discotecaEntries)
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(eq(discotecaEntries.id, id))
      .limit(1)
      .then(a => a?.[0]);
  })

  static getGenreNamesForEntry = maybeTransaction('getGenreNamesForEntry', async (client, entryId: number) => {
    return await client
      .select({ name: discotecaSubcategories.name })
      .from(discotecaEntrySubcategories)
      .innerJoin(discotecaSubcategories, eq(discotecaSubcategories.id, discotecaEntrySubcategories.subcategoryId))
      .where(eq(discotecaEntrySubcategories.entryId, entryId))
      .then(rows => rows.map(r => r.name));
  })

  static getGenresForEntry = maybeTransaction('getGenresForEntry', async (client, entryId: number) => {
    return await client
      .selectDistinct({ id: discotecaGenres.id, name: discotecaGenres.name })
      .from(discotecaEntrySubcategories)
      .innerJoin(discotecaSubcategories, eq(discotecaSubcategories.id, discotecaEntrySubcategories.subcategoryId))
      .innerJoin(discotecaGenres, eq(discotecaGenres.id, discotecaSubcategories.genreId))
      .where(eq(discotecaEntrySubcategories.entryId, entryId))
      .orderBy(discotecaGenres.name);
  })

  // ids here are discoteca_subcategories.id - what setEntryGenres expects, unlike getGenresForEntry's genre id.
  static getSubcategoriesForEntry = maybeTransaction('getSubcategoriesForEntry', async (client, entryId: number) => {
    return await client
      .select({ id: discotecaSubcategories.id, name: discotecaSubcategories.name })
      .from(discotecaEntrySubcategories)
      .innerJoin(discotecaSubcategories, eq(discotecaSubcategories.id, discotecaEntrySubcategories.subcategoryId))
      .where(eq(discotecaEntrySubcategories.entryId, entryId))
      .orderBy(discotecaSubcategories.name);
  })

  static getLinkedSingles = maybeTransaction('getLinkedSingles', async (client, albumId: number, userId: number) => {
    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        artistName: discotecaArtists.name,
        categoryEmoji: categories.emoji,
        rarityEmoji: rarities.emoji,
        ownedCount: sql<number>`coalesce(${userDiscoteca.count}, 0)::int`,
        customEmoji: userDiscoteca.customEmoji,
      })
      .from(discotecaEntries)
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, userId)))
      .leftJoin(cards, eq(cards.id, discotecaArtists.cardId))
      .leftJoin(cardSubcategories, and(eq(cardSubcategories.cardId, cards.id), eq(cardSubcategories.isMain, true)))
      .leftJoin(subcategories, eq(subcategories.id, cardSubcategories.subcategoryId))
      .leftJoin(categories, eq(categories.id, subcategories.categoryId))
      .where(and(eq(discotecaEntries.albumId, albumId), eq(discotecaEntries.type, 'single')))
      .orderBy(rarities.weight, discotecaEntries.name);
  })

  // one page of what is in `scope`, rarest first. total and owned count the whole scope, filteredTotal what the filters leave
  private static async entriesPage(client: DrizzleClient, scope: SQL | undefined, userId: number, limit: number, offset: number, { ownedFilter, rarityNames, query, ownedFirst }: EntryFilters = {}) {
    const isOwned = sql`coalesce(${userDiscoteca.count}, 0) > 0`;
    const filters = and(
      ownedFilter === 'owned' ? isOwned : ownedFilter === 'missing' ? sql`NOT ${isOwned}` : undefined,
      rarityNames?.length ? inArray(rarities.name, rarityNames) : undefined,
      query ? nameMatches(query) : undefined,
    );
    const mine = and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, userId));

    const [rows, [counts]] = await Promise.all([
      client
        .select(entryRow)
        .from(discotecaEntries)
        .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
        .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
        .leftJoin(userDiscoteca, mine)
        .leftJoin(cards, eq(cards.id, discotecaArtists.cardId))
        .leftJoin(cardSubcategories, and(eq(cardSubcategories.cardId, cards.id), eq(cardSubcategories.isMain, true)))
        .leftJoin(subcategories, eq(subcategories.id, cardSubcategories.subcategoryId))
        .leftJoin(categories, eq(categories.id, subcategories.categoryId))
        .where(and(scope, filters))
        .orderBy(...(ownedFirst ? [desc(isOwned)] : []), rarities.weight, discotecaEntries.name, discotecaEntries.id)
        .limit(limit)
        .offset(offset),
      client
        .select({
          total: sql<number>`count(*)::int`,
          owned: sql<number>`(count(*) FILTER (WHERE ${isOwned}))::int`,
          filteredTotal: sql<number>`(count(*) FILTER (WHERE ${filters ?? sql`true`}))::int`,
        })
        .from(discotecaEntries)
        .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
        .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
        .leftJoin(userDiscoteca, mine)
        .where(scope),
    ]);
    return { rows, ...counts! };
  }

  static getEntriesForGenre = maybeTransaction('getEntriesForGenre', async (client, subcategoryId: number, userId: number, limit: number, offset: number, filters?: EntryFilters) => {
    const inGenre = client.select({ id: discotecaEntrySubcategories.entryId }).from(discotecaEntrySubcategories).where(eq(discotecaEntrySubcategories.subcategoryId, subcategoryId));
    return await DiscotecaDB.entriesPage(client, inArray(discotecaEntries.id, inGenre), userId, limit, offset, filters);
  })

  static getEntriesByType = maybeTransaction('getEntriesByType', async (client, type: 'single' | 'album', userId: number, limit: number, offset: number, filters?: EntryFilters) => {
    return await DiscotecaDB.entriesPage(client, eq(discotecaEntries.type, type), userId, limit, offset, filters);
  })

  static getArtistEntriesPage = maybeTransaction('getArtistEntriesPage', async (client, artistId: number, userId: number, limit: number, offset: number, filters?: EntryFilters) => {
    return await DiscotecaDB.entriesPage(client, eq(discotecaEntries.artistId, artistId), userId, limit, offset, filters);
  })

  static searchEntriesPage = maybeTransaction('searchEntriesPage', async (client, userId: number, query: string, limit: number, offset: number) => {
    return await DiscotecaDB.entriesPage(client, undefined, userId, limit, offset, { query });
  })

  // how much of each genre the player has, the fullest first
  static getGenreProgress = maybeTransaction('getGenreProgress', async (client, userId: number, { query, ids, limit = 20, offset = 0 }: { query?: string; ids?: number[]; limit?: number; offset?: number } = {}) => {
    const where = ids ? inArray(discotecaSubcategories.id, ids) : query ? sql`immutable_unaccent(${discotecaSubcategories.name}) ilike immutable_unaccent(${'%' + query + '%'})` : undefined;
    const total = sql<number>`count(*)::int`;
    const owned = sql<number>`(count(*) FILTER (WHERE ${userDiscoteca.count} > 0))::int`;
    const rows = await client
      .select({
        id: discotecaSubcategories.id,
        name: sql<string>`${discotecaSubcategories.emoji} || ' ' || ${discotecaSubcategories.name}`,
        imageUrl: discotecaSubcategories.imageUrl,
        total,
        owned,
        isGoal: sql<boolean>`EXISTS (SELECT 1 FROM ${discotecaGenreGoals} WHERE ${discotecaGenreGoals.userId} = ${userId} AND ${discotecaGenreGoals.subcategoryId} = ${discotecaSubcategories.id})`,
        found: sql<number>`(count(*) OVER ())::int`,
      })
      .from(discotecaSubcategories)
      .innerJoin(discotecaEntrySubcategories, eq(discotecaEntrySubcategories.subcategoryId, discotecaSubcategories.id))
      .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntrySubcategories.entryId), eq(userDiscoteca.userId, userId)))
      .where(where)
      .groupBy(discotecaSubcategories.id)
      .orderBy(sql`${owned} DESC`, discotecaSubcategories.name)
      .limit(limit)
      .offset(offset);
    return { rows: rows.map(({ found: _, ...row }) => row), total: rows[0]?.found ?? 0 };
  })

  // a few covers, for the site to show what is in there. the same ones all day, so browsers keep them
  static getSampleCovers = maybeTransaction('getSampleCovers', async (client, limit: number, genreId?: number) => {
    const inGenre = genreId === undefined ? undefined : sql`EXISTS (SELECT 1 FROM ${discotecaEntrySubcategories} es WHERE es."entryId" = ${discotecaEntries.id} AND es."subcategoryId" = ${genreId})`;
    return client.select({ id: discotecaEntries.id, name: discotecaEntries.name, imageUrl: sql<string>`${discotecaEntries.artworkUrl}` }).from(discotecaEntries)
      .where(and(sql`${discotecaEntries.artworkUrl} IS NOT NULL`, inGenre)).orderBy(sql`md5(${discotecaEntries.id}::text || current_date::text)`).limit(limit);
  })

  // like CardsDB.getCollectionPeeks
  static getGenrePeeks = maybeTransaction('getGenrePeeks', async (client, userId: number, ids: number[], have: number, missing: number) => {
    if (ids.length === 0) return [];
    const { rows } = await client.execute<{ groupId: number; id: number; name: string; imageUrl: string | null; owned: boolean }>(sql`
      SELECT * FROM (
        SELECT *, row_number() OVER (PARTITION BY "groupId", owned ORDER BY weight, id) AS place FROM (
          SELECT ${discotecaEntrySubcategories.subcategoryId} AS "groupId", ${discotecaEntries.id} AS id, ${discotecaEntries.name} AS name, ${discotecaEntries.artworkUrl} AS "imageUrl",
            ${rarities.weight} AS weight, COALESCE(${userDiscoteca.count}, 0) > 0 AS owned
          FROM ${discotecaEntrySubcategories} JOIN ${discotecaEntries} ON ${discotecaEntries.id} = ${discotecaEntrySubcategories.entryId} JOIN ${rarities} ON ${rarities.id} = ${discotecaEntries.rarityId}
          LEFT JOIN ${userDiscoteca} ON ${userDiscoteca.entryId} = ${discotecaEntries.id} AND ${userDiscoteca.userId} = ${userId}
          WHERE ${inArray(discotecaEntrySubcategories.subcategoryId, ids)}
        ) marked
      ) placed WHERE place <= CASE WHEN owned THEN ${have}::int ELSE ${missing}::int END ORDER BY "groupId", owned DESC, place`);
    return rows;
  })

  static getArtistProgress = maybeTransaction('getArtistProgress', async (client, userId: number, { query, limit = 20, offset = 0 }: { query?: string; limit?: number; offset?: number } = {}) => {
    const where = query ? sql`immutable_unaccent(${discotecaArtists.name}) ilike immutable_unaccent(${'%' + query + '%'})` : undefined;
    const total = sql<number>`count(*)::int`;
    const owned = sql<number>`(count(*) FILTER (WHERE ${userDiscoteca.count} > 0))::int`;
    const rows = await client
      .select({
        id: discotecaArtists.id,
        name: discotecaArtists.name,
        imageUrl: sql<string | null>`coalesce(${discotecaArtists.imageUrl}, ${cards.imageUrl})`,
        total,
        owned,
        found: sql<number>`(count(*) OVER ())::int`,
      })
      .from(discotecaArtists)
      .innerJoin(discotecaEntries, eq(discotecaEntries.artistId, discotecaArtists.id))
      .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, userId)))
      .leftJoin(cards, eq(cards.id, discotecaArtists.cardId))
      .where(where)
      .groupBy(discotecaArtists.id, cards.id)
      .orderBy(sql`${owned} DESC`, discotecaArtists.name, discotecaArtists.id)
      .limit(limit)
      .offset(offset);
    return { rows: rows.map(({ found: _, ...row }) => row), total: rows[0]?.found ?? 0 };
  })

  static getOverallCounts = maybeTransaction('getOverallCounts', async (client, userId: number) => {
    const [totalRow, ownedRow] = await Promise.all([
      client.select({ total: sql<number>`count(*)::int` }).from(discotecaEntries).then(a => a?.[0]),
      client
        .select({ owned: sql<number>`count(*)::int` })
        .from(userDiscoteca)
        .where(and(eq(userDiscoteca.userId, userId), gt(userDiscoteca.count, 0)))
        .then(a => a?.[0]),
    ]);
    return { total: totalRow?.total ?? 0, owned: ownedRow?.owned ?? 0 };
  })

  static getEntryByAppleMusicId = maybeTransaction('getEntryByAppleMusicId', async (client, appleMusicId: string) => {
    return await client.select().from(discotecaEntries).where(eq(discotecaEntries.appleMusicId, appleMusicId)).limit(1).then(a => a?.[0]);
  })

  // sameCardOnly: found just because the name leads to the same card. staff has to confirm it, with addArtistAppleId, or ask again with isNamesake
  static getOrCreateArtist = maybeTransaction('getOrCreateArtist', async (
    client, appleMusicArtistId: string, name: string, isNamesake = false,
  ): Promise<(typeof discotecaArtists.$inferSelect & { sameCardOnly?: true }) | undefined> => {
    const [existing] = await client.select().from(discotecaArtists).where(eq(discotecaArtists.appleMusicArtistId, appleMusicArtistId)).limit(1);
    if (existing) return existing;

    // this apple music artist id may have been merged into another artist previously - follow the alias
    const aliased = await client
      .select({ artist: discotecaArtists })
      .from(discotecaArtistAppleIds)
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaArtistAppleIds.artistId))
      .where(eq(discotecaArtistAppleIds.appleMusicArtistId, appleMusicArtistId))
      .limit(1)
      .then(a => a?.[0]?.artist);
    if (aliased) return aliased;

    // artist cards can be filed under either the general music category or the girasia (idol) one
    const musicCategories = await client.select({ id: categories.id }).from(categories).where(inArray(categories.name, ['Música', 'GIRÁSIA']));

    let cardId: number | undefined;
    if (!isNamesake && musicCategories.length > 0) {
      const matches = await client
        .select({ id: cards.id })
        .from(cards)
        .innerJoin(cardSubcategories, eq(cardSubcategories.cardId, cards.id))
        .innerJoin(subcategories, eq(subcategories.id, cardSubcategories.subcategoryId))
        .where(and(inArray(subcategories.categoryId, musicCategories.map(c => c.id)), sql`immutable_unaccent(${cards.name}) = immutable_unaccent(${name})`));
      if (matches.length === 1) cardId = matches[0]!.id;
    }

    // apple music has some artists under two ids
    const [sameCard] = cardId ? await client.select().from(discotecaArtists).where(eq(discotecaArtists.cardId, cardId)).orderBy(discotecaArtists.id).limit(1) : [];
    if (sameCard) return { ...sameCard, sameCardOnly: true };

    const [inserted] = await client
      .insert(discotecaArtists)
      .values({ appleMusicArtistId, name, cardId })
      .onConflictDoNothing({ target: discotecaArtists.appleMusicArtistId })
      .returning();
    if (inserted) return inserted;

    // another concurrent call won the insert race - return the row it created
    return await client.select().from(discotecaArtists).where(eq(discotecaArtists.appleMusicArtistId, appleMusicArtistId)).limit(1).then(a => a?.[0]);
  })

  static addArtistAppleId = maybeTransaction('addArtistAppleId', async (client, artistId: number, appleMusicArtistId: string) => {
    await client.insert(discotecaArtistAppleIds).values({ appleMusicArtistId, artistId }).onConflictDoNothing();
  })

  static setArtistCard = maybeTransaction('setArtistCard', async (client, artistId: number, cardId: number | null, cardName?: string) => {
    return await client.update(discotecaArtists).set(cardName ? { cardId, name: cardName } : { cardId }).where(eq(discotecaArtists.id, artistId)).returning().then(a => a?.[0]);
  })

  static getArtist = maybeTransaction('getArtist', async (client, id: number) => {
    return await client.select().from(discotecaArtists).where(eq(discotecaArtists.id, id)).limit(1).then(a => a?.[0]);
  })

  static getArtistsByIds = maybeTransaction('getArtistsByIds', async (client, ids: number[]) => {
    if (ids.length === 0) return [];
    return await client.select().from(discotecaArtists).where(inArray(discotecaArtists.id, ids));
  })

  static getArtistByCardId = maybeTransaction('getArtistByCardId', async (client, cardId: number) => {
    return await client.select().from(discotecaArtists).where(eq(discotecaArtists.cardId, cardId)).limit(1).then(a => a?.[0]);
  })

  static mergeArtists = maybeTransaction('mergeArtists', async (client, sourceId: number, targetId: number) => {
    const [source] = await client.select().from(discotecaArtists).where(eq(discotecaArtists.id, sourceId)).limit(1);
    if (!source) return;

    await client.update(discotecaEntries).set({ artistId: targetId }).where(eq(discotecaEntries.artistId, sourceId));
    await client.update(discotecaArtistAppleIds).set({ artistId: targetId }).where(eq(discotecaArtistAppleIds.artistId, sourceId));
    await client
      .insert(discotecaArtistAppleIds)
      .values({ appleMusicArtistId: source.appleMusicArtistId, artistId: targetId })
      .onConflictDoUpdate({ target: discotecaArtistAppleIds.appleMusicArtistId, set: { artistId: targetId } });
    await client.delete(discotecaArtists).where(eq(discotecaArtists.id, sourceId));
  })

  // same shape as CardsDB.claimUnannouncedSubcategories - `entries` is every entry currently on the artist, not just the ones freshly claimed (mergeArtists can move one in from an already-announced artist).
  static claimUnannouncedArtists = maybeTransaction('claimUnannouncedArtists', async (client, cutoff: Date, onlyIds?: number[]) => {
    const claimConditions = [isNull(discotecaArtists.announcedAt), lt(discotecaArtists.createdAt, cutoff)];
    if (onlyIds) claimConditions.push(inArray(discotecaArtists.id, onlyIds));

    const claimedArtists = await client
      .update(discotecaArtists)
      .set({ announcedAt: sql`now()` })
      .where(and(...claimConditions))
      .returning();
    if (claimedArtists.length === 0) return [];

    const artistIds = claimedArtists.map(a => a.id);

    // an entry moved in from an already-announced artist keeps its own announcedAt, but is still listed below.
    await client
      .update(discotecaEntries)
      .set({ announcedAt: sql`now()` })
      .where(and(isNull(discotecaEntries.announcedAt), inArray(discotecaEntries.artistId, artistIds)));

    const allEntries = await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name, type: discotecaEntries.type, artistId: discotecaEntries.artistId, rarityEmoji: rarities.emoji, rarityWeight: rarities.weight })
      .from(discotecaEntries)
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(inArray(discotecaEntries.artistId, artistIds));

    const entriesByArtist = new Map<number, typeof allEntries>();
    for (const row of allEntries) {
      const group = entriesByArtist.get(row.artistId);
      if (group) group.push(row); else entriesByArtist.set(row.artistId, [row]);
    }
    for (const group of entriesByArtist.values()) group.sort((a, b) => a.rarityWeight - b.rarityWeight || a.id - b.id);

    return claimedArtists.map(artist => ({
      ...artist,
      entries: (entriesByArtist.get(artist.id) ?? []).map(({ id, name, type, rarityEmoji }) => ({ id, name, type, rarityEmoji })),
    }));
  })

  // Claims every eligible entry; ones already claimed via claimUnannouncedArtists are skipped naturally (see above).
  static claimUnannouncedEntries = maybeTransaction('claimUnannouncedEntries', async (client, cutoff: Date, onlyIds?: number[]) => {
    const claimConditions = [isNull(discotecaEntries.announcedAt), lt(discotecaEntries.createdAt, cutoff)];
    if (onlyIds) claimConditions.push(inArray(discotecaEntries.id, onlyIds));

    const claimed = await client
      .update(discotecaEntries)
      .set({ announcedAt: sql`now()` })
      .where(and(...claimConditions))
      .returning({ id: discotecaEntries.id });
    if (claimed.length === 0) return [];

    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        type: discotecaEntries.type,
        rarityEmoji: rarities.emoji,
        artistId: discotecaArtists.id,
        artistName: discotecaArtists.name,
      })
      .from(discotecaEntries)
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .where(inArray(discotecaEntries.id, claimed.map(c => c.id)))
      // lower weight = rarer (RARITY_RANK_SQL in gacha.ts)
      .orderBy(discotecaArtists.id, rarities.weight, discotecaEntries.id);
  })

  static setArtistImage = maybeTransaction('setArtistImage', async (client, artistId: number, imageUrl: string) => {
    await client.update(discotecaArtists).set({ imageUrl }).where(eq(discotecaArtists.id, artistId));
  })

  // WHERE expression must match discoteca_artists_name_trgm_idx's expression exactly for the index to be used
  static searchArtistsByName = maybeTransaction('searchArtistsByName', async (client, query: string, limit: number = 100) => {
    return await client
      .select({ id: discotecaArtists.id, name: discotecaArtists.name, cardId: discotecaArtists.cardId })
      .from(discotecaArtists)
      .where(sql`immutable_unaccent(${discotecaArtists.name}) ilike immutable_unaccent(${'%' + query + '%'})`)
      .limit(limit);
  })

  // eligibility is in the WHERE, so copies can't be lost between a check and the write
  static setCustomEmoji = maybeTransaction('setEntryCustomEmoji', async (client, userId: number, entryId: number, emoji: string) => {
    const [updated] = await client
      .update(userDiscoteca)
      .set({ customEmoji: emoji })
      .where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId), sql`${userDiscoteca.count} >= ${cativeiroThreshold(entryId)}`))
      .returning({ entryId: userDiscoteca.entryId });
    return { ok: !!updated };
  })

  static clearCustomEmoji = maybeTransaction('clearEntryCustomEmoji', async (client, userId: number, entryId: number) => {
    const [updated] = await client
      .update(userDiscoteca)
      .set({ customEmoji: null })
      .where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId)))
      .returning({ entryId: userDiscoteca.entryId });
    return { ok: !!updated };
  })

  static getCativeiroEligibleEntries = maybeTransaction('getCativeiroEligibleEntries', async (client, userId: number, { limit = 20, offset = 0, filter }: { limit?: number; offset?: number; filter?: CustomizationFilter } = {}) => {
    const where = and(eq(userDiscoteca.userId, userId), gte(userDiscoteca.count, rarities.cativeiroThreshold));
    const [rows, [counted]] = await Promise.all([
      client
        .select({
          id: discotecaEntries.id,
          name: discotecaEntries.name,
          type: discotecaEntries.type,
          imageUrl: discotecaEntries.artworkUrl,
          artistName: discotecaArtists.name,
          rarityEmoji: rarities.emoji,
          ownedCount: userDiscoteca.count,
          customEmoji: userDiscoteca.customEmoji,
          customMediaUrl: userDiscoteca.customMediaUrl,
        })
        .from(userDiscoteca)
        .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
        .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
        .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
        .where(and(where, filter && customizedWith(userDiscoteca, filter)))
        .orderBy(rarities.weight, discotecaEntries.id)
        .limit(limit)
        .offset(offset),
      client
        .select(cativeiroCounts(userDiscoteca))
        .from(userDiscoteca)
        .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
        .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
        .where(where),
    ]);
    const { total, ...counts } = counted!;
    return { rows, total, counts };
  })

  static getUserDiscoteca = maybeTransaction('getUserDiscoteca', async (client, userId: number, entryId: number) => {
    return await client.select().from(userDiscoteca).where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId))).limit(1).then(a => a?.[0]);
  })

  static listOwnedEntries = maybeTransaction('listOwnedEntries', async (
    client, userId: number, type: 'single' | 'album', opts: { query?: string; limit?: number; offset?: number } = {},
  ) => {
    const { query, limit = 25, offset = 0 } = opts;
    const where = and(
      eq(userDiscoteca.userId, userId),
      gt(userDiscoteca.count, 0),
      eq(discotecaEntries.type, type),
      query ? nameMatches(query) : undefined,
    );

    const rows = await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name, artistName: discotecaArtists.name, artworkUrl: discotecaEntries.artworkUrl })
      .from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .where(where)
      .orderBy(discotecaEntries.name, discotecaEntries.id)
      .limit(limit)
      .offset(offset);

    const total = await client
      .select({ total: sql<number>`count(*)::int` })
      .from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .where(where)
      .then(a => a?.[0]?.total ?? 0);

    return { rows, total };
  })

  static hasAnyUserDiscoteca = maybeTransaction('hasAnyUserDiscoteca', async (client, userId: number) => {
    return !!(await client.select({ x: sql`1` }).from(userDiscoteca).where(and(eq(userDiscoteca.userId, userId), gt(userDiscoteca.count, 0))).limit(1).then(a => a?.[0]));
  })

  static getArtistWorkCounts = maybeTransaction('getArtistWorkCounts', async (client, userId: number, artistId: number) => {
    const [totalRow, ownedRow] = await Promise.all([
      client.select({ total: sql<number>`count(*)::int` }).from(discotecaEntries).where(eq(discotecaEntries.artistId, artistId)).then(a => a?.[0]),
      client
        .select({ owned: sql<number>`count(*)::int` })
        .from(userDiscoteca)
        .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
        .where(and(eq(discotecaEntries.artistId, artistId), eq(userDiscoteca.userId, userId), gt(userDiscoteca.count, 0)))
        .then(a => a?.[0]),
    ]);
    return { owned: ownedRow?.owned ?? 0, total: totalRow?.total ?? 0 };
  })

  static getEntriesForArtist = maybeTransaction('getEntriesForArtist', async (client, artistId: number, userId: number) => {
    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        type: discotecaEntries.type,
        rarityEmoji: rarities.emoji,
        rarityName: rarities.name,
        ownedCount: sql<number>`coalesce(${userDiscoteca.count}, 0)::int`,
        customEmoji: userDiscoteca.customEmoji,
      })
      .from(discotecaEntries)
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, userId)))
      .where(eq(discotecaEntries.artistId, artistId))
      .orderBy(discotecaEntries.type, rarities.weight, discotecaEntries.name);
  })

  static getArtistsPage = maybeTransaction('getArtistsPage', async (client, userId: number, limit: number, offset: number) => {
    const [rows, totalRow] = await Promise.all([
      client
        .select({
          id: discotecaArtists.id,
          name: discotecaArtists.name,
          cardId: discotecaArtists.cardId,
          rarityEmoji: rarities.emoji,
          totalWorks: sql<number>`count(distinct ${discotecaEntries.id})::int`,
          ownedWorks: sql<number>`count(distinct ${userDiscoteca.entryId}) filter (where ${userDiscoteca.count} > 0)::int`,
        })
        .from(discotecaArtists)
        .leftJoin(cards, eq(cards.id, discotecaArtists.cardId))
        .leftJoin(rarities, eq(rarities.id, cards.rarityId))
        .leftJoin(discotecaEntries, eq(discotecaEntries.artistId, discotecaArtists.id))
        .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, userId)))
        .groupBy(discotecaArtists.id, rarities.emoji)
        .orderBy(discotecaArtists.id)
        .limit(limit)
        .offset(offset),
      client.select({ total: sql<number>`count(*)::int` }).from(discotecaArtists).then(a => a?.[0]),
    ]);
    return { rows, total: totalRow?.total ?? 0 };
  })

  static searchEntriesByName = maybeTransaction('searchEntriesByName', async (client, query: string, limit: number = 100, type?: 'single' | 'album') => {
    return await client
      .select({
        id: discotecaEntries.id,
        name: discotecaEntries.name,
        artistName: discotecaArtists.name,
        type: discotecaEntries.type,
      })
      .from(discotecaEntries)
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .where(and(
        nameMatches(query),
        type ? eq(discotecaEntries.type, type) : undefined,
      ))
      .limit(limit);
  })

  static findDuplicateEntry = maybeTransaction('findDuplicateEntry', async (client, name: string, artistId: number, type: 'single' | 'album') => {
    return await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name })
      .from(discotecaEntries)
      .where(and(
        eq(discotecaEntries.artistId, artistId),
        eq(discotecaEntries.type, type),
        sql`immutable_unaccent(lower(${discotecaEntries.name})) = immutable_unaccent(lower(${name}))`,
      ))
      .limit(1)
      .then(a => a?.[0]);
  })

  static getUnlinkedSinglesByArtist = maybeTransaction('getUnlinkedSinglesByArtist', async (client, artistId: number) => {
    return await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name })
      .from(discotecaEntries)
      .where(and(eq(discotecaEntries.artistId, artistId), eq(discotecaEntries.type, 'single'), isNull(discotecaEntries.albumId)));
  })

  static linkSingleToAlbum = maybeTransaction('linkSingleToAlbum', async (client, entryId: number, albumId: number) => {
    await client.update(discotecaEntries).set({ albumId }).where(eq(discotecaEntries.id, entryId));
  })

  static updateEntry = maybeTransaction('updateEntry', async (client, id: number, data: { name: string; rarityId: number; albumId?: number | null }) => {
    return await client.update(discotecaEntries).set(data).where(eq(discotecaEntries.id, id)).returning().then(a => a?.[0]);
  })

  static cacheAlbumTracks = maybeTransaction('cacheAlbumTracks', async (client, entryId: number, tracks: { trackAppleMusicId: string; name: string }[]) => {
    if (tracks.length === 0) return;
    await client.insert(discotecaAlbumTracks).values(tracks.map(t => ({ entryId, trackAppleMusicId: t.trackAppleMusicId, name: t.name })));
  })

  static findAlbumTrackMatch = maybeTransaction('findAlbumTrackMatch', async (client, artistId: number, trackName: string) => {
    return await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name })
      .from(discotecaAlbumTracks)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, discotecaAlbumTracks.entryId))
      .where(and(
        eq(discotecaEntries.artistId, artistId),
        eq(discotecaEntries.type, 'album'),
        sql`lower(trim(${discotecaAlbumTracks.name})) = lower(trim(${trackName}))`,
      ))
      .limit(1)
      .then(a => a?.[0]);
  })

  static setEntryGenres = maybeTransaction('setEntryGenres', async (client, entryId: number, subcategoryIds: number[]) => {
    await client.delete(discotecaEntrySubcategories).where(eq(discotecaEntrySubcategories.entryId, entryId));
    if (subcategoryIds.length === 0) return;
    await client.insert(discotecaEntrySubcategories).values(subcategoryIds.map(subcategoryId => ({ entryId, subcategoryId })));
  })

  static addUserDiscoteca = maybeTransaction('addUserDiscoteca', async (client, userId: number, entryId: number) => {
    return (await DiscotecaDB.grantWithClient(client, userId, [{ entryId, count: 1 }]))[0]!;
  })

  // the one decrement: conditional UPDATE (so the check and the write can't race), row deleted at zero. Returns the remaining count, or null when the user doesn't have `count` (or, with requireTradable, it isn't tradable).
  private static async decrementEntry(client: DrizzleClient, userId: number, entryId: number, count: number, opts: { requireTradable?: boolean } = {}): Promise<number | null> {
    const [row] = await client
      .update(userDiscoteca)
      .set({
        count: sql`${userDiscoteca.count} - ${count}`,
        customEmoji: keepIfEnough(userDiscoteca.customEmoji, entryId, count),
        customMediaUrl: keepIfEnough(userDiscoteca.customMediaUrl, entryId, count),
        customMediaType: keepIfEnough(userDiscoteca.customMediaType, entryId, count),
      })
      .where(and(
        eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId), gte(userDiscoteca.count, count),
        ...(opts.requireTradable ? [eq(userDiscoteca.tradable, true)] : []),
      ))
      .returning();
    if (!row) return null;
    if (row.count === 0) await client.delete(userDiscoteca).where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId)));
    return row.count;
  }

  // discoteca leg of CardsDB.executeMixedTrade. tradable is in the WHERE itself, closing the gap vs a trade finalizing after the entry was marked non-tradable.
  static async decrementForTradeWithClient(client: DrizzleClient, userId: number, entryId: number, count: number): Promise<void> {
    if ((await DiscotecaDB.decrementEntry(client, userId, entryId, count, { requireTradable: true })) === null) throw new InsufficientDiscotecaEntryError(userId, entryId);
  }

  // the one increment. items can't repeat an entry, and go in id order so two grants can't wait for each other
  static async grantWithClient(client: DrizzleClient, userId: number, items: { entryId: number; count: number }[]): Promise<EntryGain[]> {
    if (items.length === 0) return [];
    const rows = await client
      .insert(userDiscoteca)
      .values(items.toSorted((a, b) => a.entryId - b.entryId).map(({ entryId, count }) => ({ userId, entryId, count })))
      .onConflictDoUpdate({
        target: [userDiscoteca.userId, userDiscoteca.entryId],
        set: { count: sql`${userDiscoteca.count} + excluded.${sql.identifier(userDiscoteca.count.name)}`, updatedAt: sql`now()` },
      })
      .returning({ entryId: userDiscoteca.entryId, count: userDiscoteca.count });
    const gained = new Map(items.map(i => [i.entryId, i.count]));
    return rows.map(r => ({ entryId: r.entryId, previousCount: r.count - gained.get(r.entryId)!, newCount: r.count }));
  }

  static getOwnedEntryQuantities = maybeTransaction('getOwnedEntryQuantities', async (client, userId: number, entryIds: number[]) => {
    if (entryIds.length === 0) return [];
    return await client
      .select({ entryId: userDiscoteca.entryId, count: userDiscoteca.count })
      .from(userDiscoteca)
      .where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, entryIds), gte(userDiscoteca.count, 1)));
  })

  static getEntriesByIds = maybeTransaction('getEntriesByIds', async (client, ids: number[]) => {
    if (ids.length === 0) return [];
    return await client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name, type: discotecaEntries.type, artistName: discotecaArtists.name, artworkUrl: discotecaEntries.artworkUrl, rarityEmoji: rarities.emoji, rarityName: rarities.name })
      .from(discotecaEntries)
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(inArray(discotecaEntries.id, ids))
      .orderBy(discotecaEntries.id);
  })

  // /doardisco's `*` case - mirrors CardsDB.getAllOwnedCardIds.
  static getAllOwnedEntryIds = maybeTransaction('getAllOwnedEntryIds', async (client, userId: number) => {
    return await client
      .select({ entryId: userDiscoteca.entryId, count: userDiscoteca.count })
      .from(userDiscoteca)
      .where(and(eq(userDiscoteca.userId, userId), gt(userDiscoteca.count, 0)));
  })

  // deliberately NOT gated on tradable, unlike decrementForTradeWithClient - donations bypass the trade-only flag, same as CardsDB.executeTrade's card decrement.
  static async decrementForDonationWithClient(client: DrizzleClient, userId: number, entryId: number, count: number): Promise<void> {
    if ((await DiscotecaDB.decrementEntry(client, userId, entryId, count)) === null) throw new InsufficientDiscotecaEntryError(userId, entryId);
  }

  // one-sided transfer (recipient offer empty) - stays here rather than CardsDB.executeMixedTrade, which would wrongly require tradable.
  static executeDonation = maybeTransaction('executeDonation', async (client, donorId: number, offer: { entryId: number; count: number }[], recipientId: number) => {
    if (donorId === recipientId) throw new Error('executeDonation: donorId and recipientId must differ');
    const ids = offer.map(o => o.entryId);
    if (new Set(ids).size !== ids.length) throw new Error('executeDonation: an offer must not list the same discoteca entry twice');
    if (offer.some(o => o.count <= 0)) throw new Error('executeDonation: offer counts must be positive');

    for (const { entryId, count } of offer) await DiscotecaDB.decrementForDonationWithClient(client, donorId, entryId, count);
    return await DiscotecaDB.grantWithClient(client, recipientId, offer);
  })

  // mirrors CardsDB.tryDecrementOneWithClient - used by AuditDB.revertDiscotecaDonation.
  static async tryDecrementOneWithClient(client: DrizzleClient, userId: number, entryId: number): Promise<boolean> {
    return (await DiscotecaDB.decrementEntry(client, userId, entryId, 1)) !== null;
  }

  static async getEntryRarityIdWithClient(client: DrizzleClient, entryId: number): Promise<number | null> {
    const [row] = await client.select({ rarityId: discotecaEntries.rarityId }).from(discotecaEntries).where(eq(discotecaEntries.id, entryId)).limit(1);
    return row?.rarityId ?? null;
  }

  // any discoteca entry of rarityId userId owns - AuditDB.revertDiscotecaDonation's "same tier" fallback step.
  static async findOwnedEntryOfRarityWithClient(client: DrizzleClient, userId: number, rarityId: number): Promise<number | null> {
    const [row] = await client
      .select({ entryId: userDiscoteca.entryId })
      .from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
      .where(and(eq(userDiscoteca.userId, userId), eq(discotecaEntries.rarityId, rarityId), gte(userDiscoteca.count, 1)))
      .limit(1);
    return row?.entryId ?? null;
  }

  // mirrors CardsDB.discardUserCards/discardUserCardsTx, reusing the same rarity-keyed reward table - no tradable check since selling only touches the seller's own copy.
  static sellUserDiscoteca = async (userId: number, entryIds: number[]) => {
    const incomeInflationRate = await EconomyDB.getIncomeInflationRate();
    try {
      return await DiscotecaDB.sellUserDiscotecaTx(userId, entryIds, incomeInflationRate);
    } catch (e) {
      if (e instanceof InsufficientDiscotecaEntryError) return { ok: false as const, reason: 'missing_or_not_owned' as const, entryId: e.entryId };
      throw e;
    }
  }

  private static sellUserDiscotecaTx = maybeTransaction('sellUserDiscoteca', async (client, userId: number, entryIds: number[], incomeInflationRate: number) => {
    const requestedQty = new Map<number, number>();
    for (const id of entryIds) requestedQty.set(id, (requestedQty.get(id) ?? 0) + 1);
    const uniqueIds = [...requestedQty.keys()];
    if (uniqueIds.length === 0) return { ok: true as const, results: [], totalCoinsAwarded: 0 };

    const owned = await client
      .select({ entryId: userDiscoteca.entryId, count: userDiscoteca.count, rarityName: rarities.name })
      .from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, uniqueIds)));

    const ownedById = new Map(owned.map(o => [o.entryId, o]));

    for (const [entryId, qty] of requestedQty) {
      const row = ownedById.get(entryId);
      if (!row || row.count < qty) return { ok: false as const, reason: 'missing_or_not_owned' as const, entryId };
    }

    const results: { entryId: number; remainingCount: number; coinsAwarded: number }[] = [];
    let totalCoinsAwarded = 0;

    for (const [entryId, qty] of requestedQty) {
      const row = ownedById.get(entryId)!;
      const reward = calculateCardDiscardReward(row.rarityName, qty, incomeInflationRate);

      const remaining = await DiscotecaDB.decrementEntry(client, userId, entryId, qty);
      if (remaining === null) throw new InsufficientDiscotecaEntryError(userId, entryId);

      results.push({ entryId, remainingCount: remaining, coinsAwarded: reward });
      totalCoinsAwarded += reward;
    }

    if (totalCoinsAwarded > 0) {
      await client.update(users).set({ coins: sql`${users.coins} + ${totalCoinsAwarded}` }).where(eq(users.id, userId));
    }

    return { ok: true as const, results, totalCoinsAwarded };
  })

  static setEntryTradable = maybeTransaction('setEntryTradable', async (client, userId: number, entryId: number | number[], tradable: boolean) => {
    await client
      .update(userDiscoteca)
      .set({ tradable })
      .where(and(eq(userDiscoteca.userId, userId), inArray(userDiscoteca.entryId, [entryId].flat())));
  })

  static isEntryTradable = maybeTransaction('isEntryTradable', async (client, userId: number, entryId: number) => {
    return await client
      .select({ tradable: userDiscoteca.tradable })
      .from(userDiscoteca)
      .where(and(eq(userDiscoteca.userId, userId), eq(userDiscoteca.entryId, entryId)))
      .limit(1)
      .then(a => a?.[0]?.tradable ?? false);
  })

  static setFavoriteAlbum = maybeTransaction('setFavoriteAlbum', async (client, userId: number, entryId: number) => {
    await client.update(userProfiles).set({ favoriteDiscotecaAlbumId: entryId }).where(eq(userProfiles.userId, userId));
  })

  static setFavoriteSingle = maybeTransaction('setFavoriteSingle', async (client, userId: number, entryId: number) => {
    await client.update(userProfiles).set({ favoriteDiscotecaSingleId: entryId }).where(eq(userProfiles.userId, userId));
  })

  static isFavorite = maybeTransaction('isFavoriteEntry', async (client, userId: number, entryId: number) => {
    const rows = await client
      .select({ userId: userProfiles.userId })
      .from(userProfiles)
      .where(and(eq(userProfiles.userId, userId), or(eq(userProfiles.favoriteDiscotecaAlbumId, entryId), eq(userProfiles.favoriteDiscotecaSingleId, entryId))));
    return rows.length > 0;
  })

  static getPreviewCacheEntry = maybeTransaction('getPreviewCacheEntry', async (client, appleMusicTrackId: string) => {
    return await client
      .select()
      .from(discotecaPreviewCache)
      .where(eq(discotecaPreviewCache.appleMusicTrackId, appleMusicTrackId))
      .limit(1)
      .then(a => a?.[0]);
  })

  static setPreviewCacheEntry = maybeTransaction('setPreviewCacheEntry', async (client, appleMusicTrackId: string, mediaRef: string) => {
    return await client
      .insert(discotecaPreviewCache)
      .values({ appleMusicTrackId, mediaRef })
      .onConflictDoUpdate({ target: discotecaPreviewCache.appleMusicTrackId, set: { mediaRef } })
      .returning()
      .then(a => a?.[0]);
  })

  static setEntryTelegramFileId = maybeTransaction('setEntryTelegramFileId', async (client, entryId: number, fileId: string, fileUniqueId: string) => {
    await client
      .update(discotecaEntries)
      .set({ telegramFileId: fileId, telegramFileUniqueId: fileUniqueId })
      .where(eq(discotecaEntries.id, entryId));
  })

  static addToWishlist = maybeTransaction('addToWishlist', async (client, userId: number, ids: number | number[]) => {
    const entryIds = [ids].flat();
    if (entryIds.length === 0) return [];
    const nextPosition = await client
      .select({ max: sql<number>`COALESCE(MAX(${discotecaWishlist.position}), -1) + 1` })
      .from(discotecaWishlist)
      .where(eq(discotecaWishlist.userId, userId))
      .then(a => a?.[0]?.max ?? 0);

    const inserted = await client
      .insert(discotecaWishlist)
      .values(entryIds.map((entryId, i) => ({ userId, entryId, position: nextPosition + i })))
      .onConflictDoNothing()
      .returning({ entryId: discotecaWishlist.entryId });
    return inserted.map(r => r.entryId);
  })

  static removeFromWishlist = maybeTransaction('removeFromWishlist', async (client, userId: number, ids: number | number[]) => {
    const entryIds = [ids].flat();
    if (entryIds.length === 0) return [];
    const removed = await client
      .delete(discotecaWishlist)
      .where(and(eq(discotecaWishlist.userId, userId), inArray(discotecaWishlist.entryId, entryIds)))
      .returning({ entryId: discotecaWishlist.entryId });
    return removed.map(r => r.entryId);
  })

  static reorderWishlist = maybeTransaction('reorderDiscotecaWishlist', async (client, userId: number, entryIds: number[]) => {
    await saveOrder(client, discotecaWishlist, discotecaWishlist.entryId, eq(discotecaWishlist.userId, userId), entryIds);
  })

  static isOnWishlist = maybeTransaction('isOnWishlist', async (client, userId: number, entryId: number) => {
    return !!(await client
      .select()
      .from(discotecaWishlist)
      .where(and(eq(discotecaWishlist.userId, userId), eq(discotecaWishlist.entryId, entryId)))
      .limit(1)
      .then(a => a?.[0]));
  })

  static compareWishlists = maybeTransaction('compareDiscotecaWishlists', async (client, userId: number, otherUserId: number) => {
    const wantedFrom = (ownerId: number, wantsId: number) => client
      .select({ id: discotecaEntries.id, name: discotecaEntries.name, type: discotecaEntries.type, artistName: discotecaArtists.name, ownedCount: userDiscoteca.count })
      .from(userDiscoteca)
      .innerJoin(discotecaEntries, eq(discotecaEntries.id, userDiscoteca.entryId))
      .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
      .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
      .innerJoin(discotecaWishlist, and(eq(discotecaWishlist.entryId, userDiscoteca.entryId), eq(discotecaWishlist.userId, wantsId)))
      .where(and(eq(userDiscoteca.userId, ownerId), eq(userDiscoteca.tradable, true)))
      .orderBy(rarities.weight, discotecaEntries.id);
    const [iHaveTheyWant, theyHaveIWant] = await Promise.all([wantedFrom(userId, otherUserId), wantedFrom(otherUserId, userId)]);
    return { iHaveTheyWant, theyHaveIWant };
  })

  static getWishlist = maybeTransaction('getWishlist', async (
    client, userId: number, opts: { owned?: boolean; limit?: number; offset?: number; viewerId?: number; sortBy?: 'rarity' | 'name' | 'newest' } = {},
  ) => {
    const { owned, limit = 20, offset = 0, viewerId = userId, sortBy } = opts;
    const where = and(eq(discotecaWishlist.userId, userId),
      owned ? inArray(discotecaWishlist.entryId, client.select({ id: userDiscoteca.entryId }).from(userDiscoteca).where(eq(userDiscoteca.userId, userId))) : undefined);

    const [rows, totalRow] = await Promise.all([
      client
        .select(entryRow)
        .from(discotecaWishlist)
        .innerJoin(discotecaEntries, eq(discotecaEntries.id, discotecaWishlist.entryId))
        .innerJoin(discotecaArtists, eq(discotecaArtists.id, discotecaEntries.artistId))
        .innerJoin(rarities, eq(rarities.id, discotecaEntries.rarityId))
        .leftJoin(userDiscoteca, and(eq(userDiscoteca.entryId, discotecaEntries.id), eq(userDiscoteca.userId, viewerId)))
        .leftJoin(cards, eq(cards.id, discotecaArtists.cardId))
        .leftJoin(cardSubcategories, and(eq(cardSubcategories.cardId, cards.id), eq(cardSubcategories.isMain, true)))
        .leftJoin(subcategories, eq(subcategories.id, cardSubcategories.subcategoryId))
        .leftJoin(categories, eq(categories.id, subcategories.categoryId))
        .where(where)
        .orderBy(...{
          default: [discotecaWishlist.position], rarity: [desc(discotecaEntries.rarityId), discotecaEntries.name], name: [discotecaEntries.name], newest: [desc(discotecaEntries.id)],
        }[sortBy ?? 'default'], discotecaEntries.id)
        .limit(limit)
        .offset(offset),
      client.select({ total: sql<number>`count(*)::int` }).from(discotecaWishlist).where(where).then(a => a?.[0]),
    ]);

    return { rows, total: totalRow?.total ?? 0 };
  })
}
