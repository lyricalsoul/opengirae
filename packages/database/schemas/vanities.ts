import {
    integer,
    pgTable,
    text,
    boolean,
    timestamp,
    pgEnum,
    unique,
    index,
} from "drizzle-orm/pg-core";
import {
    users
} from './users'
import { PROFILE_THEMES } from '../constants'

export const storeItemTypes = pgEnum("store_item_types", ["background", "sticker", "profile"])
export const storeItems = pgTable("store_items", {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    title: text().notNull(),
    description: text().notNull(),
    type: storeItemTypes("type").notNull(),
    price: integer().notNull(),
    itemURL: text().notNull(),
    // only for profile designs: how the generator draws it
    theme: text({ enum: PROFILE_THEMES }).unique(),
    // sold for prestige instead of coins
    prestigePrice: integer(),

    createdAt: timestamp().notNull().defaultNow(),
    // set to the cron's schedTime once claimed - also doubles as the announcement's batch key
    announcedAt: timestamp(),

    isAvailable: boolean().notNull().default(true),
    isSearchable: boolean().notNull().default(true)
}, (table) => [
    unique().on(table.title, table.type),
]);

export const boughtItems = pgTable("bought_items", {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    userId: integer().notNull().references(() => users.id),
    itemId: integer().notNull().references(() => storeItems.id, { onDelete: "cascade" }),
    boughtAt: timestamp().notNull().defaultNow(),
    // the inflation-adjusted amount actually charged - storeItems.price can drift after purchase, so this is the source of truth for a refund
    pricePaid: integer(),
}, (table) => [
    unique().on(table.userId, table.itemId),
    // /loja's purchaseCount join filters by itemId
    index("bought_items_item_idx").on(table.itemId),
]);
