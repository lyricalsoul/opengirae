CREATE TYPE "public"."trade_listing_status" AS ENUM('open', 'traded', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."trade_offer_kind" AS ENUM('offer', 'match', 'direct');--> statement-breakpoint
CREATE TYPE "public"."trade_offer_status" AS ENUM('waiting', 'accepted', 'declined', 'countered', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."trade_side" AS ENUM('from', 'to');--> statement-breakpoint
CREATE TABLE "trade_listing_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trade_listing_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"listingId" integer NOT NULL,
	"option" integer NOT NULL,
	"cardId" integer,
	"entryId" integer,
	"count" integer NOT NULL,
	CONSTRAINT "trade_listing_items_unique" UNIQUE NULLS NOT DISTINCT("listingId","option","cardId","entryId"),
	CONSTRAINT "trade_listing_items_one_item" CHECK (num_nonnulls("trade_listing_items"."cardId", "trade_listing_items"."entryId") = 1),
	CONSTRAINT "trade_listing_items_count" CHECK ("trade_listing_items"."count" BETWEEN 1 AND 10),
	CONSTRAINT "trade_listing_items_option" CHECK ("trade_listing_items"."option" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE TABLE "trade_listings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trade_listings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"userId" integer NOT NULL,
	"givesTroco" boolean DEFAULT true NOT NULL,
	"wantsWishlist" boolean DEFAULT false NOT NULL,
	"status" "trade_listing_status" DEFAULT 'open' NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trade_offer_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trade_offer_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"offerId" integer NOT NULL,
	"side" "trade_side" NOT NULL,
	"cardId" integer,
	"entryId" integer,
	"count" integer NOT NULL,
	CONSTRAINT "trade_offer_items_unique" UNIQUE NULLS NOT DISTINCT("offerId","side","cardId","entryId"),
	CONSTRAINT "trade_offer_items_one_item" CHECK (num_nonnulls("trade_offer_items"."cardId", "trade_offer_items"."entryId") = 1),
	CONSTRAINT "trade_offer_items_count" CHECK ("trade_offer_items"."count" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "trade_offers" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "trade_offers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"fromUserId" integer NOT NULL,
	"toUserId" integer NOT NULL,
	"listingId" integer,
	"previousOfferId" integer,
	"kind" "trade_offer_kind" DEFAULT 'offer' NOT NULL,
	"status" "trade_offer_status" DEFAULT 'waiting' NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"answeredAt" timestamp,
	"notifiedAt" timestamp,
	"answerNotifiedAt" timestamp,
	"gains" jsonb,
	CONSTRAINT "trade_offers_two_players" CHECK ("trade_offers"."fromUserId" <> "trade_offers"."toUserId")
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "enableTradeMarket" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_listing_items" ADD CONSTRAINT "trade_listing_items_listingId_trade_listings_id_fk" FOREIGN KEY ("listingId") REFERENCES "public"."trade_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_listing_items" ADD CONSTRAINT "trade_listing_items_cardId_cards_id_fk" FOREIGN KEY ("cardId") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_listing_items" ADD CONSTRAINT "trade_listing_items_entryId_discoteca_entries_id_fk" FOREIGN KEY ("entryId") REFERENCES "public"."discoteca_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_listings" ADD CONSTRAINT "trade_listings_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD CONSTRAINT "trade_offer_items_offerId_trade_offers_id_fk" FOREIGN KEY ("offerId") REFERENCES "public"."trade_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD CONSTRAINT "trade_offer_items_cardId_cards_id_fk" FOREIGN KEY ("cardId") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD CONSTRAINT "trade_offer_items_entryId_discoteca_entries_id_fk" FOREIGN KEY ("entryId") REFERENCES "public"."discoteca_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_fromUserId_users_id_fk" FOREIGN KEY ("fromUserId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_toUserId_users_id_fk" FOREIGN KEY ("toUserId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_listingId_trade_listings_id_fk" FOREIGN KEY ("listingId") REFERENCES "public"."trade_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_offers" ADD CONSTRAINT "trade_offers_previousOfferId_trade_offers_id_fk" FOREIGN KEY ("previousOfferId") REFERENCES "public"."trade_offers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trade_listing_items_card_idx" ON "trade_listing_items" USING btree ("cardId") WHERE "trade_listing_items"."cardId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trade_listing_items_entry_idx" ON "trade_listing_items" USING btree ("entryId") WHERE "trade_listing_items"."entryId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trade_listings_open_idx" ON "trade_listings" USING btree ("userId") WHERE "trade_listings"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "trade_listings_one_wishlist_idx" ON "trade_listings" USING btree ("userId") WHERE "trade_listings"."status" = 'open' AND "trade_listings"."wantsWishlist";--> statement-breakpoint
CREATE INDEX "trade_offer_items_card_idx" ON "trade_offer_items" USING btree ("cardId") WHERE "trade_offer_items"."cardId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trade_offer_items_entry_idx" ON "trade_offer_items" USING btree ("entryId") WHERE "trade_offer_items"."entryId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "trade_offers_to_idx" ON "trade_offers" USING btree ("toUserId","id");--> statement-breakpoint
CREATE INDEX "trade_offers_from_idx" ON "trade_offers" USING btree ("fromUserId","id");--> statement-breakpoint
CREATE UNIQUE INDEX "trade_offers_match_idx" ON "trade_offers" USING btree ("listingId","toUserId") WHERE "trade_offers"."kind" = 'match';--> statement-breakpoint
CREATE INDEX "trade_offers_waiting_idx" ON "trade_offers" USING btree ("listingId") WHERE "trade_offers"."status" = 'waiting';--> statement-breakpoint
CREATE INDEX "trade_offers_unsent_idx" ON "trade_offers" USING btree ("id") WHERE "trade_offers"."notifiedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "trade_offers_unsent_answer_idx" ON "trade_offers" USING btree ("id") WHERE "trade_offers"."status" IN ('accepted', 'declined') AND "trade_offers"."answerNotifiedAt" IS NULL;