CREATE TYPE "public"."ascension_status" AS ENUM('waiting', 'done', 'refused', 'cancelled', 'expired', 'changed');--> statement-breakpoint
CREATE TABLE "ascension_accounts" (
	"ascensionId" integer NOT NULL,
	"userId" integer NOT NULL,
	"asked" boolean NOT NULL,
	"acceptedAt" timestamp,
	CONSTRAINT "ascension_accounts_ascensionId_userId_pk" PRIMARY KEY("ascensionId","userId")
);
--> statement-breakpoint
CREATE TABLE "ascensions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ascensions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"userId" integer NOT NULL,
	"status" "ascension_status" DEFAULT 'waiting' NOT NULL,
	"promised" integer NOT NULL,
	"received" integer,
	"refusedBy" integer,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"notifiedAt" timestamp
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "enablePrestige" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD COLUMN "ownsEdgy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "prestige" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "drawRateLevel" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "drawLimitLevel" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "legendaryLevel" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "rareLevel" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "boostLevel" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "boostedSubcategoryId" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "ascendedAt" timestamp;--> statement-breakpoint
ALTER TABLE "ascension_accounts" ADD CONSTRAINT "ascension_accounts_ascensionId_ascensions_id_fk" FOREIGN KEY ("ascensionId") REFERENCES "public"."ascensions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ascension_accounts" ADD CONSTRAINT "ascension_accounts_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ascensions" ADD CONSTRAINT "ascensions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ascensions" ADD CONSTRAINT "ascensions_refusedBy_users_id_fk" FOREIGN KEY ("refusedBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ascension_accounts_user_idx" ON "ascension_accounts" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "ascensions_user_idx" ON "ascensions" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "ascensions_open_idx" ON "ascensions" USING btree ("id") WHERE "ascensions"."notifiedAt" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_boostedSubcategoryId_subcategories_id_fk" FOREIGN KEY ("boostedSubcategoryId") REFERENCES "public"."subcategories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "users_boosted_subcategory_idx" ON "users" USING btree ("boostedSubcategoryId") WHERE "users"."boostedSubcategoryId" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_prestige_not_negative" CHECK ("users"."prestige" >= 0);--> statement-breakpoint
UPDATE "user_profiles" SET "ownsEdgy" = true WHERE "profileTheme" IS NOT NULL;