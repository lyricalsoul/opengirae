import { and, eq, isNull, sql } from "drizzle-orm";
import type { userCards } from "./schemas/cards";
import type { userDiscoteca } from "./schemas/discoteca";

export const CUSTOMIZATION_FILTERS = ['video', 'photo', 'none'] as const;
export type CustomizationFilter = (typeof CUSTOMIZATION_FILTERS)[number];

type Owned = typeof userCards | typeof userDiscoteca;

// 'none' leaves out what has only an emoji, which is a customization too
export const customizedWith = (owned: Owned, filter: CustomizationFilter) =>
  filter === 'none' ? and(isNull(owned.customMediaUrl), isNull(owned.customEmoji)) : eq(owned.customMediaType, filter);

const countOf = (owned: Owned, filter: CustomizationFilter) => sql<number>`(count(*) FILTER (WHERE ${customizedWith(owned, filter)}))::int`;

export const cativeiroCounts = (owned: Owned) => ({
  total: sql<number>`count(*)::int`,
  video: countOf(owned, 'video'),
  photo: countOf(owned, 'photo'),
  none: countOf(owned, 'none'),
});
