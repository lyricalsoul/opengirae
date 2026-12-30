CREATE TYPE "public"."web_account_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."web_signal_kind" AS ENUM('device', 'browser', 'network');--> statement-breakpoint
CREATE TABLE "web_account_signals" (
	"accountId" uuid NOT NULL,
	"kind" "web_signal_kind" NOT NULL,
	"hash" text NOT NULL,
	"seenAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web_account_signals_accountId_kind_hash_pk" PRIMARY KEY("accountId","kind","hash"),
	CONSTRAINT "web_account_signals_is_hashed" CHECK ("web_account_signals"."hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "web_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"emailStem" text NOT NULL,
	"displayName" text NOT NULL,
	"language" text NOT NULL,
	"device" text NOT NULL,
	"firstCardId" integer,
	"status" "web_account_status" DEFAULT 'pending' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"decidedAt" timestamp with time zone,
	"decidedBy" text,
	"decisionEmailedAt" timestamp with time zone,
	CONSTRAINT "web_accounts_email_is_normal" CHECK ("web_accounts"."email" = lower("web_accounts"."email") AND length("web_accounts"."email") BETWEEN 6 AND 254),
	CONSTRAINT "web_accounts_decided" CHECK (("web_accounts"."status" = 'pending') = ("web_accounts"."decidedAt" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "web_first_cards" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"cardId" integer NOT NULL,
	"deviceHash" text NOT NULL,
	"browserHash" text NOT NULL,
	"networkHash" text NOT NULL,
	"isCopy" boolean DEFAULT false NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"usedBy" uuid,
	"usedAt" timestamp with time zone,
	CONSTRAINT "web_first_cards_token_is_hashed" CHECK ("web_first_cards"."tokenHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "web_login_codes" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"codeHash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"networkHash" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"verifiedAt" timestamp with time zone,
	"usedAt" timestamp with time zone,
	CONSTRAINT "web_login_codes_token_is_hashed" CHECK ("web_login_codes"."tokenHash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "web_login_codes_code_is_hashed" CHECK ("web_login_codes"."codeHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "web_pending_sessions" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"accountId" uuid NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	CONSTRAINT "web_pending_sessions_token_is_hashed" CHECK ("web_pending_sessions"."tokenHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "web_account_signals" ADD CONSTRAINT "web_account_signals_accountId_web_accounts_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."web_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_accounts" ADD CONSTRAINT "web_accounts_firstCardId_cards_id_fk" FOREIGN KEY ("firstCardId") REFERENCES "public"."cards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_first_cards" ADD CONSTRAINT "web_first_cards_cardId_cards_id_fk" FOREIGN KEY ("cardId") REFERENCES "public"."cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_first_cards" ADD CONSTRAINT "web_first_cards_usedBy_web_accounts_id_fk" FOREIGN KEY ("usedBy") REFERENCES "public"."web_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_pending_sessions" ADD CONSTRAINT "web_pending_sessions_accountId_web_accounts_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."web_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web_account_signals_hash_idx" ON "web_account_signals" USING btree ("kind","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "web_accounts_email_idx" ON "web_accounts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "web_accounts_status_idx" ON "web_accounts" USING btree ("status","createdAt","id");--> statement-breakpoint
CREATE INDEX "web_accounts_stem_idx" ON "web_accounts" USING btree ("emailStem");--> statement-breakpoint
CREATE INDEX "web_accounts_unsent_idx" ON "web_accounts" USING btree ("decidedAt") WHERE "web_accounts"."decidedAt" IS NOT NULL AND "web_accounts"."decisionEmailedAt" IS NULL;--> statement-breakpoint
CREATE INDEX "web_first_cards_device_idx" ON "web_first_cards" USING btree ("deviceHash");--> statement-breakpoint
CREATE INDEX "web_first_cards_network_idx" ON "web_first_cards" USING btree ("networkHash","createdAt");--> statement-breakpoint
CREATE INDEX "web_first_cards_expires_idx" ON "web_first_cards" USING btree ("expiresAt");--> statement-breakpoint
CREATE INDEX "web_login_codes_email_idx" ON "web_login_codes" USING btree ("email","createdAt");--> statement-breakpoint
CREATE INDEX "web_login_codes_network_idx" ON "web_login_codes" USING btree ("networkHash","createdAt");--> statement-breakpoint
CREATE INDEX "web_login_codes_created_idx" ON "web_login_codes" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "web_pending_sessions_account_idx" ON "web_pending_sessions" USING btree ("accountId");--> statement-breakpoint
CREATE INDEX "web_pending_sessions_expires_idx" ON "web_pending_sessions" USING btree ("expiresAt");