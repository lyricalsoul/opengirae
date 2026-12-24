CREATE TYPE "public"."folder_kind" AS ENUM('cards', 'discoteca');--> statement-breakpoint
CREATE TABLE "folder_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "folder_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"folderId" integer NOT NULL,
	"cardId" integer,
	"entryId" integer,
	"position" integer NOT NULL,
	CONSTRAINT "folder_items_unique" UNIQUE NULLS NOT DISTINCT("folderId","cardId","entryId"),
	CONSTRAINT "folder_items_one_item" CHECK (num_nonnulls("folder_items"."cardId", "folder_items"."entryId") = 1)
);
--> statement-breakpoint
CREATE TABLE "folders" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "folders_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"userId" integer NOT NULL,
	"name" text NOT NULL,
	"kind" "folder_kind" DEFAULT 'cards' NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"darkColor" text,
	"lightColor" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "folders_both_colors" CHECK (num_nonnulls("folders"."darkColor", "folders"."lightColor") <> 1)
);
--> statement-breakpoint
ALTER TABLE "folder_items" ADD CONSTRAINT "folder_items_folderId_folders_id_fk" FOREIGN KEY ("folderId") REFERENCES "public"."folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folder_items" ADD CONSTRAINT "folder_items_cardId_cards_id_fk" FOREIGN KEY ("cardId") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folder_items" ADD CONSTRAINT "folder_items_entryId_discoteca_entries_id_fk" FOREIGN KEY ("entryId") REFERENCES "public"."discoteca_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "folder_items_card_idx" ON "folder_items" USING btree ("cardId") WHERE "folder_items"."cardId" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "folder_items_entry_idx" ON "folder_items" USING btree ("entryId") WHERE "folder_items"."entryId" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "folders_name_idx" ON "folders" USING btree ("userId",lower(immutable_unaccent("name")));