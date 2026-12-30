import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { unrevealedCards } from "./eventQueries";
import { maybeTransaction, type DrizzleClient } from "./decorators";
import { isUniqueViolation } from "./errors";
import { MAX_FOLDER_ITEMS, MAX_FOLDER_NAME, MAX_FOLDERS } from "./folderRules";
import { saveOrder } from "./saveOrder";
import { cards } from "./schemas/cards";
import { discotecaEntries } from "./schemas/discoteca";
import { folderItems, folders } from "./schemas/folders";
import { users } from "./schemas/users";

// only schemas and helpers here: cards.ts and users.ts import this file

export type Folder = typeof folders.$inferSelect;
export type FolderKind = Folder['kind'];
export type FolderChanges = Partial<Pick<Folder, 'name' | 'kind' | 'text' | 'darkColor' | 'lightColor'>>;

const mine = (userId: number, id: number) => and(eq(folders.id, id), eq(folders.userId, userId));
const itemColumn = (kind: FolderKind) => kind === 'cards' ? folderItems.cardId : folderItems.entryId;

// locked, so two changes to the same pasta take turns
const lockMine = (client: DrizzleClient, userId: number, id: number) =>
  client.select().from(folders).where(mine(userId, id)).for('update').then(rows => rows[0]);

const itemIds = (client: DrizzleClient, folderId: number) =>
  client.select({ id: sql<number>`coalesce(${folderItems.cardId}, ${folderItems.entryId})` }).from(folderItems)
    .where(eq(folderItems.folderId, folderId)).orderBy(asc(folderItems.position), asc(folderItems.id)).then(rows => rows.map(r => r.id));

export async function replaceCardInFolders(client: DrizzleClient, sourceId: number, targetId: number) {
  await client.execute(sql`
    UPDATE folder_items s SET "cardId" = ${targetId} WHERE s."cardId" = ${sourceId}
      AND NOT EXISTS (SELECT 1 FROM folder_items t WHERE t."folderId" = s."folderId" AND t."cardId" = ${targetId})`);
  await client.delete(folderItems).where(eq(folderItems.cardId, sourceId));
}

// the id at the end keeps the new name unique
export async function renameClashingFolders(client: DrizzleClient, mainUserId: number, secondaryUserId: number) {
  await client.execute(sql`
    UPDATE folders s SET name = left(s.name, ${MAX_FOLDER_NAME - 13}::int) || ' (' || s.id || ')'
    WHERE s."userId" = ${secondaryUserId} AND EXISTS (
      SELECT 1 FROM folders m WHERE m."userId" = ${mainUserId} AND lower(immutable_unaccent(m.name)) = lower(immutable_unaccent(s.name)))`);
}

export class FoldersDB {
  static create = maybeTransaction('createFolder', async (client, userId: number, data: { name: string; kind?: FolderKind; text?: string }) => {
    // the player's row is the lock, so two creations can't both be the last one
    await client.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const [taken] = await client.select({ id: folders.id }).from(folders)
      .where(and(eq(folders.userId, userId), sql`lower(immutable_unaccent(${folders.name})) = lower(immutable_unaccent(${data.name}))`));
    if (taken) return { ok: false as const, reason: 'name_taken' as const, id: taken.id };
    if (await client.$count(folders, eq(folders.userId, userId)) >= MAX_FOLDERS) return { ok: false as const, reason: 'limit' as const };
    const [folder] = await client.insert(folders).values({ ...data, userId }).returning();
    return { ok: true as const, folder: folder! };
  })

  static get = maybeTransaction('getFolder', async (client, id: number) => {
    const [folder] = await client.select().from(folders).where(eq(folders.id, id));
    return folder;
  })

  // at most MAX_FOLDERS, so all of them at once
  static list = maybeTransaction('listFolders', async (client, userId: number) => {
    return await client.select({
      id: folders.id,
      name: folders.name,
      kind: folders.kind,
      count: sql<number>`(SELECT count(*)::int FROM folder_items i WHERE i."folderId" = "folders"."id")`,
      covers: sql<string[]>`ARRAY(
        SELECT coalesce(c."imageUrl", e."artworkUrl") FROM folder_items i
        LEFT JOIN cards c ON c.id = i."cardId" LEFT JOIN discoteca_entries e ON e.id = i."entryId"
        WHERE i."folderId" = "folders"."id" AND coalesce(c."imageUrl", e."artworkUrl") IS NOT NULL
        ORDER BY i.position, i.id LIMIT 3)`,
    }).from(folders).where(eq(folders.userId, userId)).orderBy(asc(folders.id));
  })

  // which of the player's pastas have this item
  static idsWith = maybeTransaction('foldersWithItem', async (client, userId: number, kind: FolderKind, itemId: number) => {
    const rows = await client.select({ id: folders.id }).from(folders).innerJoin(folderItems, eq(folderItems.folderId, folders.id))
      .where(and(eq(folders.userId, userId), eq(itemColumn(kind), itemId)));
    return rows.map(r => r.id);
  })

  // at most MAX_FOLDER_ITEMS, in the player's order
  static getItemIds = maybeTransaction('getFolderItemIds', itemIds)

  static addItems = maybeTransaction('addFolderItems', async (client, userId: number, id: number, ids: number[]) => {
    const folder = await lockMine(client, userId, id);
    if (!folder) return { ok: false as const, reason: 'not_found' as const };
    const wanted = [...new Set(ids)];
    const table = folder.kind === 'cards' ? cards : discotecaEntries;
    const known = new Set((await client.select({ id: table.id }).from(table).where(and(inArray(table.id, wanted), folder.kind === 'cards' ? sql`${table.id} NOT IN ${unrevealedCards()}` : undefined))).map(r => r.id));
    const unknown = wanted.filter(i => !known.has(i));
    if (unknown.length > 0) return { ok: false as const, reason: 'unknown' as const, ids: unknown };

    const current = new Set(await itemIds(client, id));
    const added = wanted.filter(i => !current.has(i));
    if (added.length === 0) return { ok: true as const, added };
    if (current.size + added.length > MAX_FOLDER_ITEMS) return { ok: false as const, reason: 'full' as const, count: current.size };
    const [last] = await client.select({ position: sql<number>`coalesce(max(${folderItems.position}), -1)` }).from(folderItems).where(eq(folderItems.folderId, id));
    await client.insert(folderItems).values(added.map((item, i) => ({
      folderId: id, position: last!.position + 1 + i, ...(folder.kind === 'cards' ? { cardId: item } : { entryId: item }),
    })));
    return { ok: true as const, added };
  })

  static removeItems = maybeTransaction('removeFolderItems', async (client, userId: number, id: number, ids: number[]) => {
    const folder = await lockMine(client, userId, id);
    if (!folder || ids.length === 0) return [];
    const column = itemColumn(folder.kind);
    const removed = await client.delete(folderItems).where(and(eq(folderItems.folderId, id), inArray(column, ids))).returning({ id: column });
    return removed.map(r => r.id!);
  })

  static reorder = maybeTransaction('reorderFolder', async (client, userId: number, id: number, ids: number[]) => {
    const folder = await lockMine(client, userId, id);
    if (folder) await saveOrder(client, folderItems, itemColumn(folder.kind), eq(folderItems.folderId, id), ids);
  })

  static update = async (userId: number, id: number, changes: FolderChanges) => {
    try {
      return await FoldersDB.updateTx(userId, id, changes);
    } catch (e) {
      if (isUniqueViolation(e)) return { ok: false as const, reason: 'name_taken' as const };
      throw e;
    }
  }

  private static updateTx = maybeTransaction('updateFolder', async (client, userId: number, id: number, changes: FolderChanges) => {
    const folder = await lockMine(client, userId, id);
    if (!folder) return { ok: false as const, reason: 'not_found' as const };
    if (changes.kind && changes.kind !== folder.kind && await client.$count(folderItems, eq(folderItems.folderId, id)) > 0) return { ok: false as const, reason: 'not_empty' as const };
    await client.update(folders).set(changes).where(eq(folders.id, id));
    return { ok: true as const };
  })

  static remove = maybeTransaction('removeFolder', async (client, userId: number, id: number) => {
    return (await client.delete(folders).where(mine(userId, id)).returning({ id: folders.id })).length > 0;
  })
}
