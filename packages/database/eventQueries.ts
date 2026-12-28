import { sql, type SQL } from "drizzle-orm";

const utc = (at: Date) => sql`${at.toISOString()}::timestamp`;

// for raw queries: `... AND id NOT IN ${unrevealedCards()}`. unrevealed: of an event that has never started
export const unrevealedCategories = (): SQL => sql`(SELECT id FROM categories WHERE "eventVisibleFrom" > ${utc(new Date())})`;
export const unrevealedSubcategories = (): SQL => sql`(SELECT id FROM subcategories WHERE "categoryId" IN ${unrevealedCategories()})`;
export const unrevealedCards = (): SQL => sql`(SELECT "cardId" FROM card_subcategories WHERE "isMain" AND "subcategoryId" IN ${unrevealedSubcategories()})`;

export const eventCards = sql`(SELECT cs."cardId" FROM card_subcategories cs JOIN subcategories s ON s.id = cs."subcategoryId" JOIN categories c ON c.id = s."categoryId"
  WHERE cs."isMain" AND c."eventStartsAt" IS NOT NULL)`;
