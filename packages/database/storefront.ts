import { maybeTransaction } from "./decorators";
import { storefront, storefrontPurchases } from "./schemas/storefront";
import { cards, rarities } from "./schemas/cards";
import { discotecaEntries } from "./schemas/discoteca";
import { db } from "./index";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { eventCards } from "./eventQueries";
import { CardsDB, HIPOTECA_RARITY_NAME } from "./cards";
import { DiscotecaDB } from "./discoteca";
import { EconomyDB } from "./economy";

const CARDS_ON_SALE = 6;
const ENTRIES_ON_SALE = 3;

export type StorefrontTarget = { cardId: number } | { entryId: number };

export class StorefrontUnavailableError extends Error {
  constructor(public userId: number, public target: StorefrontTarget) {
    super(`${JSON.stringify(target)} is not currently available in the storefront for user ${userId} (rotation moved on, or already bought this rotation)`);
  }
}

export class StorefrontDB {
  static refresh = maybeTransaction('refresh', async (client) => {
    const legendaries = (table: typeof cards | typeof discotecaEntries, count: number, but?: SQL) => client
      .select({ id: table.id })
      .from(table)
      .innerJoin(rarities, eq(rarities.id, table.rarityId))
      .where(and(eq(rarities.name, HIPOTECA_RARITY_NAME), but))
      .orderBy(sql`random()`)
      .limit(count)
      .then(rows => rows.map(row => row.id));

    const cardIds = await legendaries(cards, CARDS_ON_SALE, sql`${cards.id} NOT IN ${eventCards}`);
    const entryIds = await legendaries(discotecaEntries, ENTRIES_ON_SALE);
    await client.update(storefront).set({ cardIds, entryIds, refreshedAt: new Date() });
    await client.delete(storefrontPurchases);
  })

  // storefront is seeded once by its migration (6 random legendary cards, and in a later one 3 albums or singles),
  // same pattern EconomyDB's singleton row uses - not lazily created here. A lazy
  // check-then-insert on first read would race two concurrent callers into inserting two rows.
  static getState = async (): Promise<typeof storefront.$inferSelect> => {
    const [row] = await db.select().from(storefront).limit(1);
    return row!;
  }

  // pictures of any cards, only to look at. the ones of events stay out, or they would show before it starts
  // ponytail: sorts every card, a few ms for tens of thousands. pick by random ids if that grows a lot
  static randomPictures = maybeTransaction('randomCardPictures', async (client, count: number): Promise<string[]> =>
    (await client.select({ imageUrl: cards.imageUrl }).from(cards)
      .where(sql`${cards.imageUrl} LIKE 'https://%.webp' AND ${cards.id} NOT IN ${eventCards}`)
      .orderBy(sql`random()`).limit(count)).map((row) => row.imageUrl!))

  static listBought = maybeTransaction('listStorefrontBought', async (client, userId: number, storefrontId: number) =>
    client.select({ cardId: storefrontPurchases.cardId, entryId: storefrontPurchases.entryId }).from(storefrontPurchases)
      .where(and(eq(storefrontPurchases.userId, userId), eq(storefrontPurchases.storefrontId, storefrontId))))

  // who asked to be told, and what of their wishlists is on sale now
  static getWishers = maybeTransaction('getStorefrontWishers', async (client) =>
    (await client.execute<{ userId: number; cardIds: number[]; entryIds: number[] }>(sql`
      SELECT u.id AS "userId", c.ids AS "cardIds", e.ids AS "entryIds" FROM users u CROSS JOIN (SELECT * FROM storefront LIMIT 1) s
      CROSS JOIN LATERAL (SELECT COALESCE(ARRAY_AGG("cardId" ORDER BY position), '{}') AS ids FROM wishlist WHERE "userId" = u.id AND "cardId" = ANY(s."cardIds")) c
      CROSS JOIN LATERAL (SELECT COALESCE(ARRAY_AGG("entryId" ORDER BY position), '{}') AS ids FROM discoteca_wishlist WHERE "userId" = u.id AND "entryId" = ANY(s."entryIds")) e
      WHERE u."notifyWishInStore" AND NOT u."isBanned" AND CARDINALITY(c.ids) + CARDINALITY(e.ids) > 0 ORDER BY u.id`)).rows)

  // spend-then-guard ordering: insufficient funds is the common path (clean early return, nothing
  // to roll back); the guarded insert failing (stale rotation or already bought) is the rare path,
  // worth paying for a transaction rollback via throw.
  static buy = maybeTransaction('buyFromStorefront', async (
    client, userId: number, target: StorefrontTarget, expectedStorefrontId: number, price: number, incomeInflationRate: number
  ): Promise<{ ok: true } | { ok: false; reason: 'insufficient_funds' }> => {
    const paid = await EconomyDB.deductCoinsToTreasury(client, userId, price);
    if (!paid) return { ok: false, reason: 'insufficient_funds' };

    const [column, onSale, id] = 'cardId' in target
      ? [storefrontPurchases.cardId, storefront.cardIds, target.cardId] as const
      : [storefrontPurchases.entryId, storefront.entryIds, target.entryId] as const;
    const result = await client.execute<{ id: number }>(sql`
      INSERT INTO ${storefrontPurchases}
        (${sql.identifier(storefrontPurchases.userId.name)}, ${sql.identifier(column.name)}, ${sql.identifier(storefrontPurchases.storefrontId.name)})
      SELECT ${userId}, ${id}, s.id
      FROM ${storefront} s
      WHERE s.id = ${expectedStorefrontId} AND ${id} = ANY(s.${sql.identifier(onSale.name)})
      ON CONFLICT DO NOTHING
      RETURNING ${sql.identifier(storefrontPurchases.id.name)}
    `);
    if (!result.rows[0]) throw new StorefrontUnavailableError(userId, target);

    if ('cardId' in target) await CardsDB.addUserCardWithClient(client, userId, target.cardId, incomeInflationRate);
    else await DiscotecaDB.grantWithClient(client, userId, [{ entryId: target.entryId, count: 1 }]);
    return { ok: true };
  })
}
