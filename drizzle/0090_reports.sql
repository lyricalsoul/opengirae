CREATE TABLE "gift_messages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gift_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"fromUserId" integer NOT NULL,
	"toUserId" integer NOT NULL,
	"text" text NOT NULL,
	"gift" jsonb NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gift_messages_text_length" CHECK (char_length("gift_messages"."text") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "report_decisions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "report_decisions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"userId" integer NOT NULL,
	"action" text NOT NULL,
	"days" integer,
	"decidedBy" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reports_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"reporterId" integer NOT NULL,
	"reportedId" integer NOT NULL,
	"messageId" integer,
	"text" text NOT NULL,
	"reason" text NOT NULL,
	"decisionId" integer,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_once_per_message" UNIQUE("reporterId","messageId")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "bannedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mutedUntil" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "receiveMessages" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "gift_messages" ADD CONSTRAINT "gift_messages_fromUserId_users_id_fk" FOREIGN KEY ("fromUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_messages" ADD CONSTRAINT "gift_messages_toUserId_users_id_fk" FOREIGN KEY ("toUserId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_decisions" ADD CONSTRAINT "report_decisions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporterId_users_id_fk" FOREIGN KEY ("reporterId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reportedId_users_id_fk" FOREIGN KEY ("reportedId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_messageId_gift_messages_id_fk" FOREIGN KEY ("messageId") REFERENCES "public"."gift_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_decisionId_report_decisions_id_fk" FOREIGN KEY ("decisionId") REFERENCES "public"."report_decisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_messages_from_idx" ON "gift_messages" USING btree ("fromUserId","createdAt");--> statement-breakpoint
CREATE INDEX "gift_messages_to_idx" ON "gift_messages" USING btree ("toUserId");--> statement-breakpoint
CREATE INDEX "gift_messages_created_idx" ON "gift_messages" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "report_decisions_user_idx" ON "report_decisions" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "reports_reported_idx" ON "reports" USING btree ("reportedId");--> statement-breakpoint
CREATE INDEX "reports_message_idx" ON "reports" USING btree ("messageId");--> statement-breakpoint
CREATE INDEX "reports_decision_idx" ON "reports" USING btree ("decisionId");--> statement-breakpoint
CREATE INDEX "reports_open_idx" ON "reports" USING btree ("reportedId") WHERE "reports"."decisionId" IS NULL;