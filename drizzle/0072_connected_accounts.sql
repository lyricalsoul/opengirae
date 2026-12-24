ALTER TABLE "users" ADD COLUMN "connectionId" uuid;--> statement-breakpoint
CREATE INDEX "users_connection_idx" ON "users" USING btree ("connectionId") WHERE "users"."connectionId" IS NOT NULL;