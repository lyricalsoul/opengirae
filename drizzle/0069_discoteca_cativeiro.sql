ALTER TABLE "card_customization_submissions" ALTER COLUMN "cardId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "card_customization_submissions" ADD COLUMN "entryId" integer;--> statement-breakpoint
ALTER TABLE "user_discoteca" ADD COLUMN "customEmoji" text;--> statement-breakpoint
ALTER TABLE "user_discoteca" ADD COLUMN "customMediaUrl" text;--> statement-breakpoint
ALTER TABLE "user_discoteca" ADD COLUMN "customMediaType" "cativeiro_media_type";--> statement-breakpoint
ALTER TABLE "card_customization_submissions" ADD CONSTRAINT "card_customization_submissions_entryId_discoteca_entries_id_fk" FOREIGN KEY ("entryId") REFERENCES "public"."discoteca_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "card_customization_submissions_pending_entry_unique" ON "card_customization_submissions" USING btree ("userId","entryId") WHERE "card_customization_submissions"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "card_customization_submissions" ADD CONSTRAINT "card_customization_submissions_one_target" CHECK (num_nonnulls("card_customization_submissions"."cardId", "card_customization_submissions"."entryId") = 1);