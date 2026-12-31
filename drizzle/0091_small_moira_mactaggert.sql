ALTER TABLE "web_accounts" ADD COLUMN "handle" text;--> statement-breakpoint
ALTER TABLE "web_accounts" ADD COLUMN "welcomedAt" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "web_accounts_handle_idx" ON "web_accounts" USING btree ("handle");--> statement-breakpoint
ALTER TABLE "web_accounts" ADD CONSTRAINT "web_accounts_handle_is_plain" CHECK ("web_accounts"."handle" ~ '^[a-z0-9_]{3,20}$');