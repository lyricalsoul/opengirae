CREATE TABLE "past_connections" (
	"userId" integer NOT NULL,
	"pastUserId" integer NOT NULL,
	"endedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "past_connections_userId_pastUserId_pk" PRIMARY KEY("userId","pastUserId")
);
--> statement-breakpoint
ALTER TABLE "past_connections" ADD CONSTRAINT "past_connections_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_connections" ADD CONSTRAINT "past_connections_pastUserId_users_id_fk" FOREIGN KEY ("pastUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "past_connections_past_user_idx" ON "past_connections" USING btree ("pastUserId");