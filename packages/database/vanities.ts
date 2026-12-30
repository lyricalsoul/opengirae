import { REFUND_WINDOW_MS } from "./constants";
import { isUniqueViolation } from "./errors";
import { maybeTransaction } from "./decorators";
import { storeItems, boughtItems, type storeItemTypes } from "./schemas/vanities";
import { userProfiles } from "./schemas/users";
import { EconomyDB } from "./economy";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";

type StoreItemType = (typeof storeItemTypes.enumValues)[number]

const EQUIPPED = { background: 'equipedBackgroundId', sticker: 'equipedStickerId', profile: 'equipedProfileId' } as const satisfies Record<StoreItemType, keyof typeof userProfiles.$inferSelect>;

const onSale = (type: StoreItemType, query?: string) =>
  and(eq(storeItems.type, type), eq(storeItems.isAvailable, true), isNull(storeItems.prestigePrice), query ? ilike(storeItems.title, `%${query}%`) : undefined);

export class VanitiesDB {
  static listAllStoreItems = maybeTransaction('listAllStoreItems', async (client) => {
    return await client.select().from(storeItems).orderBy(storeItems.id);
  })

  static getStoreItemsByIds = maybeTransaction('getStoreItemsByIds', async (client, ids: number[]) => {
    if (ids.length === 0) return [];
    return await client.select().from(storeItems).where(inArray(storeItems.id, ids));
  })

  static getStoreItemById = maybeTransaction('getStoreItemById', async (client, id: number) => {
    return await client.select().from(storeItems).where(eq(storeItems.id, id)).limit(1).then(a => a?.[0]);
  })

  static searchStoreItemsByType = maybeTransaction('searchStoreItemsByType', async (client, type: StoreItemType, query: string, limit: number = 100) => {
    return await client
      .select()
      .from(storeItems)
      .where(and(eq(storeItems.type, type), ilike(storeItems.title, `%${query}%`)))
      .limit(limit);
  })

  static listStoreItemsByType = maybeTransaction('listStoreItemsByType', async (client, type: StoreItemType) => {
    return await client
      .select()
      .from(storeItems)
      .where(and(eq(storeItems.type, type), eq(storeItems.isAvailable, true)))
      .orderBy(storeItems.id);
  })

  static listStoreItemsByPopularity = maybeTransaction('listStoreItemsByPopularity', async (
    client, type: StoreItemType, opts: { query?: string; limit?: number; offset?: number } = {},
  ) => {
    const { query, limit = 20, offset = 0 } = opts;
    const where = onSale(type, query);

    const [rows, totalResult] = await Promise.all([
      client
        .select({
          id: storeItems.id, title: storeItems.title, description: storeItems.description,
          price: storeItems.price, itemURL: storeItems.itemURL, type: storeItems.type,
          createdAt: storeItems.createdAt,
          purchaseCount: sql<number>`CAST(COUNT(${boughtItems.id}) AS INTEGER)`,
        })
        .from(storeItems)
        .leftJoin(boughtItems, eq(boughtItems.itemId, storeItems.id))
        .where(where)
        .groupBy(storeItems.id)
        .orderBy(desc(sql`COUNT(${boughtItems.id})`), desc(storeItems.id))
        .limit(limit)
        .offset(offset),
      client.select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` }).from(storeItems).where(where).then(r => r[0]?.total ?? 0),
    ]);

    return { rows, total: totalResult };
  })

  static listStoreItemsByRecency = maybeTransaction('listStoreItemsByRecency', async (
    client, type: StoreItemType, opts: { query?: string; limit?: number; offset?: number } = {},
  ) => {
    const { query, limit = 20, offset = 0 } = opts;
    const where = onSale(type, query);

    const [rows, totalResult] = await Promise.all([
      client
        .select({
          id: storeItems.id, title: storeItems.title, description: storeItems.description,
          price: storeItems.price, itemURL: storeItems.itemURL, type: storeItems.type,
          createdAt: storeItems.createdAt,
        })
        .from(storeItems)
        .where(where)
        .orderBy(desc(storeItems.createdAt), desc(storeItems.id))
        .limit(limit)
        .offset(offset),
      client.select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` }).from(storeItems).where(where).then(r => r[0]?.total ?? 0),
    ]);

    return { rows, total: totalResult };
  })

  static listStoreItemsByPrice = maybeTransaction('listStoreItemsByPrice', async (
    client, type: StoreItemType, opts: { query?: string; limit?: number; offset?: number } = {},
  ) => {
    const { query, limit = 20, offset = 0 } = opts;
    const where = onSale(type, query);

    const rows = await client
      .select({
        id: storeItems.id, title: storeItems.title, description: storeItems.description,
        price: storeItems.price, itemURL: storeItems.itemURL, type: storeItems.type,
        createdAt: storeItems.createdAt,
      })
      .from(storeItems)
      .where(where)
      .orderBy(storeItems.price, storeItems.id)
      .limit(limit)
      .offset(offset);

    const total = await client
      .select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` })
      .from(storeItems)
      .where(where)
      .then(r => r[0]?.total ?? 0);

    return { rows, total };
  })

  static listOwnedStoreItems = maybeTransaction('listOwnedStoreItems', async (
    client, userId: number, type: StoreItemType,
    opts: { query?: string; equippedId?: number | null; limit?: number; offset?: number } = {},
  ) => {
    const { query, equippedId, limit = 50, offset = 0 } = opts;
    const where = and(eq(boughtItems.userId, userId), eq(storeItems.type, type), query ? ilike(storeItems.title, `%${query}%`) : undefined);

    const rows = await client
      .select({
        id: storeItems.id, title: storeItems.title, description: storeItems.description,
        price: storeItems.price, itemURL: storeItems.itemURL, type: storeItems.type, theme: storeItems.theme,
      })
      .from(boughtItems)
      .innerJoin(storeItems, eq(storeItems.id, boughtItems.itemId))
      .where(where)
      .orderBy(sql`CASE WHEN ${storeItems.id} = ${equippedId ?? -1} THEN 0 ELSE 1 END`, storeItems.id)
      .limit(limit)
      .offset(offset);

    const total = await client
      .select({ total: sql<number>`CAST(COUNT(*) AS INTEGER)` })
      .from(boughtItems)
      .innerJoin(storeItems, eq(storeItems.id, boughtItems.itemId))
      .where(where)
      .then(r => r[0]?.total ?? 0);

    return { rows, total };
  })

  static hasBought = maybeTransaction('hasBought', async (client, userId: number, itemId: number): Promise<boolean> => {
    return !!(await client
      .select()
      .from(boughtItems)
      .where(and(eq(boughtItems.userId, userId), eq(boughtItems.itemId, itemId)))
      .limit(1)
      .then(a => a?.[0]));
  })

  static purchaseItem = maybeTransaction('purchaseItem', async (client, userId: number, itemId: number, price: number) => {
    const ok = await EconomyDB.deductCoinsToTreasury(client, userId, price);
    if (!ok) return { ok: false as const, reason: 'insufficient_funds' as const };

    const [item] = await client.insert(boughtItems).values({ userId, itemId, pricePaid: price }).returning();
    return { ok: true as const, item };
  })

  static buyItem = async (userId: number, itemId: number): Promise<
    { ok: true; chargedPrice: number } | { ok: false; reason: 'not_found' | 'insufficient_funds' | 'already_owned' }
  > => {
    const item = await VanitiesDB.getStoreItemById(itemId);
    if (!item || !item.isAvailable || item.prestigePrice !== null) return { ok: false, reason: 'not_found' };
    if (await VanitiesDB.hasBought(userId, itemId)) return { ok: false, reason: 'already_owned' };

    const chargedPrice = await EconomyDB.applyInflation(item.price);
    const result = await VanitiesDB.purchaseItem(userId, itemId, chargedPrice).catch((e: unknown) => {
      if (isUniqueViolation(e)) return { ok: false as const, reason: 'already_owned' as const };
      throw e;
    });
    if (!result.ok) return result;
    return { ok: true, chargedPrice };
  }

  static equipItem = maybeTransaction('equipItem', async (client, userId: number, type: StoreItemType, itemId: number): Promise<
    { ok: true; title: string } | { ok: false; reason: 'not_owned' | 'not_found' }
  > => {
    // locked, or a refund at the same moment would give the coins back and leave it on
    const owned = await client.select().from(boughtItems).where(and(eq(boughtItems.userId, userId), eq(boughtItems.itemId, itemId))).limit(1).for('update').then(a => !!a[0]);
    if (!owned) return { ok: false, reason: 'not_owned' };

    const [item] = await client.select().from(storeItems).where(eq(storeItems.id, itemId)).limit(1);
    if (item?.type !== type) return { ok: false, reason: 'not_found' };

    await client.update(userProfiles).set({ [EQUIPPED[type]]: itemId }).where(eq(userProfiles.userId, userId));
    return { ok: true, title: item.title };
  })

  // back to the default design, which isn't an item
  static unequipDesign = maybeTransaction('unequipDesign', async (client, userId: number): Promise<void> => {
    await client.update(userProfiles).set({ equipedProfileId: null }).where(eq(userProfiles.userId, userId));
  })

  static listOwnedDesigns = maybeTransaction('listOwnedDesigns', async (client, userId: number) =>
    client.select({ id: storeItems.id, title: storeItems.title }).from(boughtItems).innerJoin(storeItems, eq(storeItems.id, boughtItems.itemId))
      .where(and(eq(boughtItems.userId, userId), eq(storeItems.type, 'profile'))).orderBy(storeItems.id))

  // items bought within REFUND_WINDOW_MS with a known pricePaid - older rows never have one, so aren't refundable
  static getRefundableItems = maybeTransaction('getRefundableItems', async (client, userId: number) => {
    const cutoff = new Date(Date.now() - REFUND_WINDOW_MS);
    return await client
      .select({
        id: storeItems.id, title: storeItems.title, type: storeItems.type,
        pricePaid: boughtItems.pricePaid, boughtAt: boughtItems.boughtAt,
      })
      .from(boughtItems)
      .innerJoin(storeItems, eq(storeItems.id, boughtItems.itemId))
      .where(and(eq(boughtItems.userId, userId), gte(boughtItems.boughtAt, cutoff), isNotNull(boughtItems.pricePaid)))
      .orderBy(desc(boughtItems.boughtAt));
  })

  // TOCTOU-safe: the window check and the delete are the same conditional DELETE - see 00-overview.md's TOCTOU section.
  static refundItem = maybeTransaction('refundItem', async (client, userId: number, itemId: number): Promise<
    { ok: true; title: string; refundedPrice: number } | { ok: false; reason: 'not_refundable' }
  > => {
    // read the item first: bailing out after the delete would commit the removal without a refund
    const [item] = await client.select().from(storeItems).where(eq(storeItems.id, itemId)).limit(1);
    if (!item) return { ok: false, reason: 'not_refundable' };

    const cutoff = new Date(Date.now() - REFUND_WINDOW_MS);
    const [deleted] = await client
      .delete(boughtItems)
      .where(and(
        eq(boughtItems.userId, userId),
        eq(boughtItems.itemId, itemId),
        gte(boughtItems.boughtAt, cutoff),
        isNotNull(boughtItems.pricePaid),
      ))
      .returning();
    if (!deleted || deleted.pricePaid == null) return { ok: false, reason: 'not_refundable' };

    await EconomyDB.refundCoinsFromTreasury(client, userId, deleted.pricePaid);

    const field = EQUIPPED[item.type];
    await client.update(userProfiles).set({ [field]: null }).where(and(eq(userProfiles.userId, userId), eq(userProfiles[field], itemId)));

    return { ok: true, title: item.title, refundedPrice: deleted.pricePaid };
  })

  // bulk ownership lookup - avoids one hasBought() call per item when rendering a browse list
  static getBoughtItemIds = maybeTransaction('getBoughtItemIds', async (client, userId: number): Promise<number[]> => {
    return await client
      .select({ itemId: boughtItems.itemId })
      .from(boughtItems)
      .where(eq(boughtItems.userId, userId))
      .then(rows => rows.map(r => r.itemId));
  })

  static getOwnedItemsByIds = maybeTransaction('getOwnedItemsByIds', async (client, userId: number, ids: number[]) => {
    if (!ids.length) return [];
    return await client
      .select({ id: storeItems.id, type: storeItems.type, title: storeItems.title, itemURL: storeItems.itemURL })
      .from(boughtItems)
      .innerJoin(storeItems, eq(storeItems.id, boughtItems.itemId))
      .where(and(eq(boughtItems.userId, userId), inArray(storeItems.id, ids)));
  })

  static getStoreItemByTitle = maybeTransaction('getStoreItemByTitle', async (client, title: string, type: StoreItemType) => {
    return await client
      .select()
      .from(storeItems)
      .where(and(eq(storeItems.title, title), eq(storeItems.type, type)))
      .limit(1)
      .then(a => a?.[0]);
  })

  static createStoreItem = maybeTransaction('createStoreItem', async (client, data: typeof storeItems.$inferInsert) => {
    return await client.insert(storeItems).values(data).returning().then(a => a?.[0]);
  })

  static updateStoreItem = maybeTransaction('updateStoreItem', async (client, id: number, data: Partial<typeof storeItems.$inferInsert>) => {
    return await client.update(storeItems).set(data).where(eq(storeItems.id, id)).returning().then(a => a?.[0]);
  })

  static deleteStoreItem = maybeTransaction('deleteStoreItem', async (client, id: number) => {
    return await client.delete(storeItems).where(eq(storeItems.id, id)).returning().then(a => a?.[0]);
  })

  // stamps announcedAt with schedTime (not now()) so a whole claimed batch shares one key
  static claimUnannouncedStoreItems = maybeTransaction('claimUnannouncedStoreItems', async (
    client, type: StoreItemType, schedTime: Date, cutoff: Date, onlyIds?: number[],
  ) => {
    const claimConditions = [isNull(storeItems.announcedAt), eq(storeItems.type, type), lt(storeItems.createdAt, cutoff)];
    if (onlyIds) claimConditions.push(inArray(storeItems.id, onlyIds));

    return await client
      .update(storeItems)
      .set({ announcedAt: schedTime })
      .where(and(...claimConditions))
      .returning({ id: storeItems.id, title: storeItems.title, itemURL: storeItems.itemURL });
  })

  // re-fetches a claimed batch by (type, announcedAt) - used to render the full announcement message
  static getStoreItemsForAnnouncementBatch = maybeTransaction('getStoreItemsForAnnouncementBatch', async (
    client, type: StoreItemType, announcedAt: Date,
  ) => {
    return await client
      .select({ id: storeItems.id, title: storeItems.title, itemURL: storeItems.itemURL })
      .from(storeItems)
      .where(and(eq(storeItems.type, type), eq(storeItems.announcedAt, announcedAt)))
      .orderBy(storeItems.id);
  })
}
