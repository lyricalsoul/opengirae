CREATE TABLE "discoteca_genre_goals" (
	"userId" integer NOT NULL,
	"subcategoryId" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "discoteca_genre_goals_userId_subcategoryId_pk" PRIMARY KEY("userId","subcategoryId")
);
--> statement-breakpoint
ALTER TABLE "discoteca_genre_goals" ADD CONSTRAINT "discoteca_genre_goals_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discoteca_genre_goals" ADD CONSTRAINT "discoteca_genre_goals_subcategoryId_discoteca_subcategories_id_fk" FOREIGN KEY ("subcategoryId") REFERENCES "public"."discoteca_subcategories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discoteca_genre_goals_sub_idx" ON "discoteca_genre_goals" USING btree ("subcategoryId");