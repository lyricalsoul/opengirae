CREATE TABLE "player_sessions" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"linkedAccountId" integer NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	CONSTRAINT "player_sessions_token_is_hashed" CHECK ("player_sessions"."tokenHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "player_sessions" ADD CONSTRAINT "player_sessions_linkedAccountId_linked_accounts_id_fk" FOREIGN KEY ("linkedAccountId") REFERENCES "public"."linked_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "player_sessions_linked_account_idx" ON "player_sessions" USING btree ("linkedAccountId");--> statement-breakpoint
CREATE INDEX "player_sessions_expires_idx" ON "player_sessions" USING btree ("expiresAt");