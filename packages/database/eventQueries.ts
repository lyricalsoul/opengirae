import { sql, type SQL } from "drizzle-orm";
import { subcategories } from "./schemas/cards";

const utc = (at: Date) => sql`${at.toISOString()}::timestamp`;

// for raw queries: `... AND id NOT IN ${unrevealedCards()}`. unrevealed: of an event that has never started
export const unrevealedCategories = (): SQL => sql`(SELECT id FROM categories WHERE "eventVisibleFrom" > ${utc(new Date())})`;
export const unrevealedSubcategories = (): SQL => sql`(SELECT id FROM subcategories WHERE "categoryId" IN ${unrevealedCategories()})`;
export const unrevealedCards = (): SQL => sql`(SELECT "cardId" FROM card_subcategories WHERE "isMain" AND "subcategoryId" IN ${unrevealedSubcategories()})`;

export const eventCards = sql`(SELECT cs."cardId" FROM card_subcategories cs JOIN subcategories s ON s.id = cs."subcategoryId" JOIN categories c ON c.id = s."categoryId"
  WHERE cs."isMain" AND c."eventStartsAt" IS NOT NULL)`;

// a tag of an event named after a normal category: /girar offers it instead of the collections of its cards
const themeNames = sql`(SELECT name FROM categories WHERE "eventStartsAt" IS NULL)`;
export const isTheme = sql<boolean>`(${subcategories.name} IN ${themeNames} AND ${subcategories.categoryId} IN (SELECT id FROM categories WHERE "eventStartsAt" IS NOT NULL))`;

// what a draw can offer. secondary subcategories are tags for card lookup, and a collection of an event needs a card without a theme
export const isOffered = sql`(${isTheme} OR (NOT ${subcategories.isSecondary} AND (
  ${subcategories.categoryId} IN (SELECT id FROM categories WHERE "eventStartsAt" IS NULL) OR EXISTS (
    SELECT 1 FROM card_subcategories cs WHERE cs."subcategoryId" = ${subcategories.id} AND NOT EXISTS (
      SELECT 1 FROM card_subcategories other JOIN subcategories t ON t.id = other."subcategoryId"
      WHERE other."cardId" = cs."cardId" AND t."categoryId" = ${subcategories.categoryId} AND t.name IN ${themeNames})))))`;
