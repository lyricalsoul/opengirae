ALTER TABLE "categories" ADD COLUMN "eventStartsAt" timestamp;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "eventEndsAt" timestamp;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "eventVisibleFrom" timestamp;--> statement-breakpoint
ALTER TABLE "subcategories" ADD COLUMN "appearsInId" integer;--> statement-breakpoint
ALTER TABLE "subcategories" ADD CONSTRAINT "subcategories_appearsInId_subcategories_id_fk" FOREIGN KEY ("appearsInId") REFERENCES "public"."subcategories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "subcategories_appears_in_idx" ON "subcategories" USING btree ("appearsInId") WHERE "subcategories"."appearsInId" IS NOT NULL;