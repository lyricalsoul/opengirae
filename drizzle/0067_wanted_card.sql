-- not ADD VALUE: postgres refuses a new enum value in the transaction that adds it, and the insert below needs it
ALTER TYPE "public"."allocation_ids" RENAME TO "allocation_ids_old";--> statement-breakpoint
CREATE TYPE "public"."allocation_ids" AS ENUM('rifa', 'procurase');--> statement-breakpoint
ALTER TABLE "treasury_allocations" ALTER COLUMN "allocationId" TYPE "public"."allocation_ids" USING "allocationId"::text::"public"."allocation_ids";--> statement-breakpoint
DROP TYPE "public"."allocation_ids_old";--> statement-breakpoint
CREATE TABLE "wanted_cards" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "wanted_cards_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"cardId" integer NOT NULL,
	"reward" integer NOT NULL,
	"startsAt" timestamp NOT NULL,
	"endsAt" timestamp NOT NULL,
	CONSTRAINT "wanted_cards_startsAt_unique" UNIQUE("startsAt")
);
--> statement-breakpoint
CREATE TABLE "wanted_claims" (
	"wantedId" integer NOT NULL,
	"userId" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "wanted_claims_wantedId_userId_pk" PRIMARY KEY("wantedId","userId")
);
--> statement-breakpoint
ALTER TABLE "wanted_cards" ADD CONSTRAINT "wanted_cards_cardId_cards_id_fk" FOREIGN KEY ("cardId") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wanted_claims" ADD CONSTRAINT "wanted_claims_wantedId_wanted_cards_id_fk" FOREIGN KEY ("wantedId") REFERENCES "public"."wanted_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wanted_claims" ADD CONSTRAINT "wanted_claims_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wanted_cards_card_idx" ON "wanted_cards" USING btree ("cardId");--> statement-breakpoint
CREATE INDEX "wanted_claims_user_idx" ON "wanted_claims" USING btree ("userId");--> statement-breakpoint
INSERT INTO "treasury_allocations" ("allocationId", "name", "percentage", "balance")
SELECT 'procurase', 'Procura-se', 5, GREATEST(0, LEAST(20000000,
  COALESCE((SELECT "treasuryBalance" FROM "economy" LIMIT 1), 0) - COALESCE((SELECT SUM("balance") FROM "treasury_allocations"), 0)));
