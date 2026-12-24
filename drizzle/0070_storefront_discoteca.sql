ALTER TABLE "storefront_purchases" ALTER COLUMN "cardId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "storefront" ADD COLUMN "entryIds" integer[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "storefront_purchases" ADD COLUMN "entryId" integer;--> statement-breakpoint
ALTER TABLE "storefront_purchases" ADD CONSTRAINT "storefront_purchases_entryId_discoteca_entries_id_fk" FOREIGN KEY ("entryId") REFERENCES "public"."discoteca_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storefront_purchases" ADD CONSTRAINT "storefront_purchases_userId_entryId_storefrontId_unique" UNIQUE("userId","entryId","storefrontId");--> statement-breakpoint
ALTER TABLE "storefront_purchases" ADD CONSTRAINT "storefront_purchases_one_target" CHECK (num_nonnulls("storefront_purchases"."cardId", "storefront_purchases"."entryId") = 1);--> statement-breakpoint
-- so the row isn't empty until the next rotation
UPDATE "storefront" SET "entryIds" = ARRAY(SELECT e."id" FROM "discoteca_entries" e INNER JOIN "rarities" r ON r."id" = e."rarityId" WHERE r."name" = 'Lendário' ORDER BY random() LIMIT 3);
