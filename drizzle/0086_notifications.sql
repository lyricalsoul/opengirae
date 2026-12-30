CREATE SCHEMA "live";
--> statement-breakpoint
CREATE TABLE "live_connections" (
	"keyHash" text PRIMARY KEY NOT NULL,
	"linkedAccountId" integer NOT NULL,
	"sessionHash" text,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_connections_key_is_hashed" CHECK ("live_connections"."keyHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "live_tickets" (
	"tokenHash" text PRIMARY KEY NOT NULL,
	"linkedAccountId" integer NOT NULL,
	"sessionHash" text,
	"expiresAt" timestamp with time zone NOT NULL,
	CONSTRAINT "live_tickets_token_is_hashed" CHECK ("live_tickets"."tokenHash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notifications_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"userId" integer NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"readAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "enableLive" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "live_connections" ADD CONSTRAINT "live_connections_linkedAccountId_linked_accounts_id_fk" FOREIGN KEY ("linkedAccountId") REFERENCES "public"."linked_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_connections" ADD CONSTRAINT "live_connections_sessionHash_player_sessions_tokenHash_fk" FOREIGN KEY ("sessionHash") REFERENCES "public"."player_sessions"("tokenHash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_tickets" ADD CONSTRAINT "live_tickets_linkedAccountId_linked_accounts_id_fk" FOREIGN KEY ("linkedAccountId") REFERENCES "public"."linked_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_tickets" ADD CONSTRAINT "live_tickets_sessionHash_player_sessions_tokenHash_fk" FOREIGN KEY ("sessionHash") REFERENCES "public"."player_sessions"("tokenHash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_connections_account_idx" ON "live_connections" USING btree ("linkedAccountId");--> statement-breakpoint
CREATE INDEX "live_connections_session_idx" ON "live_connections" USING btree ("sessionHash");--> statement-breakpoint
CREATE INDEX "live_tickets_account_idx" ON "live_tickets" USING btree ("linkedAccountId");--> statement-breakpoint
CREATE INDEX "live_tickets_session_idx" ON "live_tickets" USING btree ("sessionHash");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("userId","id");--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "notifications" USING btree ("userId","id") WHERE "notifications"."readAt" IS NULL;--> statement-breakpoint
CREATE INDEX "notifications_created_idx" ON "notifications" USING btree ("createdAt");--> statement-breakpoint
-- Everything the live service can do. Its database user has no rights on any table, only on the functions of this schema.
-- None takes a player's id: each one looks up whose the key is. They run as their owner, so every name is written in full and
-- the search path is empty, or a table made by the caller could take the place of a real one.
REVOKE ALL ON SCHEMA "live" FROM PUBLIC;--> statement-breakpoint
CREATE FUNCTION public.live_login_is_good(account integer, session text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT (SELECT s."enableLive" FROM public.settings s LIMIT 1)
		AND EXISTS (SELECT 1 FROM public.linked_accounts l JOIN public.users u ON u.id = l."userId" WHERE l.id = account AND NOT u."isBanned")
		AND (session IS NULL OR EXISTS (SELECT 1 FROM public.player_sessions p WHERE p."tokenHash" = session AND p."expiresAt" > now()))
$$;--> statement-breakpoint
-- A ticket becomes a key, once. Null: it was used, it's old, or whoever it belongs to can't play.
CREATE FUNCTION live.open(ticket text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
	found_ticket public.live_tickets;
	new_key text;
BEGIN
	DELETE FROM public.live_tickets t WHERE t."tokenHash" = encode(sha256(convert_to(left(ticket, 200), 'UTF8')), 'hex') RETURNING t.* INTO found_ticket;
	IF found_ticket."tokenHash" IS NULL OR found_ticket."expiresAt" <= now() THEN RETURN NULL; END IF;

	-- two tabs opening at once take turns, or both would count the same connections
	PERFORM 1 FROM public.linked_accounts l WHERE l.id = found_ticket."linkedAccountId" FOR NO KEY UPDATE;
	IF NOT public.live_login_is_good(found_ticket."linkedAccountId", found_ticket."sessionHash") THEN RETURN NULL; END IF;

	-- five each. the oldest goes, because after a crash of the service it belongs to nobody
	DELETE FROM public.live_connections c WHERE c."linkedAccountId" = found_ticket."linkedAccountId" AND c."keyHash" NOT IN (
		SELECT k."keyHash" FROM public.live_connections k
		WHERE k."linkedAccountId" = found_ticket."linkedAccountId" AND k."expiresAt" > now()
		ORDER BY k."createdAt" DESC, k."keyHash" LIMIT 4);

	new_key := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
	INSERT INTO public.live_connections ("keyHash", "linkedAccountId", "sessionHash", "expiresAt", "createdAt")
	VALUES (encode(sha256(convert_to(new_key, 'UTF8')), 'hex'), found_ticket."linkedAccountId", found_ticket."sessionHash", now() + interval '12 hours', clock_timestamp());
	RETURN new_key;
END $$;--> statement-breakpoint
-- How many new notifications each of these connections has, up to 100, and the id of the newest. Never what they say.
-- A key with no row stopped working: signed out, banned, too old, or never existed.
CREATE FUNCTION live.look(keys text[]) RETURNS TABLE (connection_key text, unread integer, newest integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
	IF cardinality(keys) > 1000 THEN RAISE EXCEPTION 'too many keys'; END IF;
	RETURN QUERY SELECT k,
			(SELECT count(*)::integer FROM (SELECT 1 FROM public.notifications n WHERE n."userId" = l."userId" AND n."readAt" IS NULL LIMIT 100) unread_ones),
			coalesce((SELECT n.id FROM public.notifications n WHERE n."userId" = l."userId" ORDER BY n.id DESC LIMIT 1), 0)
		FROM unnest(keys) k
		JOIN public.live_connections c ON c."keyHash" = encode(sha256(convert_to(k, 'UTF8')), 'hex')
		JOIN public.linked_accounts l ON l.id = c."linkedAccountId"
		WHERE c."expiresAt" > now() AND public.live_login_is_good(c."linkedAccountId", c."sessionHash");
END $$;--> statement-breakpoint
CREATE FUNCTION live.close(connection_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
	DELETE FROM public.live_connections c WHERE c."keyHash" = encode(sha256(convert_to(connection_key, 'UTF8')), 'hex')
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.live_login_is_good(integer, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "live" FROM PUBLIC;
