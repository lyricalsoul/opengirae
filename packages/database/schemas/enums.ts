import { pgEnum } from "drizzle-orm/pg-core";

// apart from cards.ts and discoteca.ts because both use it while they load, and they import each other
export const cativeiroMediaType = pgEnum("cativeiro_media_type", ["photo", "video"]);
