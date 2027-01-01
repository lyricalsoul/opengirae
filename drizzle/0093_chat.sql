CREATE TABLE "chat_members" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chat_members_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"roomId" integer NOT NULL,
	"userId" integer NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "chat_members_once" UNIQUE("roomId","userId")
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chat_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"roomId" integer NOT NULL,
	"userId" integer NOT NULL,
	"text" text NOT NULL,
	"offers" integer[] DEFAULT '{}' NOT NULL,
	"wants" integer[] DEFAULT '{}' NOT NULL,
	"ref" uuid NOT NULL,
	"hiddenAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_messages_length" CHECK (char_length("chat_messages"."text") <= 400 AND ("chat_messages"."text" <> '' OR cardinality("chat_messages"."offers" || "chat_messages"."wants") > 0))
);
--> statement-breakpoint
CREATE TABLE "chat_rooms" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chat_rooms_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"categoryId" integer,
	"isClosed" boolean DEFAULT false NOT NULL,
	"state" text,
	"startedById" integer,
	"startedAt" timestamp with time zone,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_rooms_one_per_category" UNIQUE("categoryId"),
	CONSTRAINT "chat_rooms_shape" CHECK (("chat_rooms"."kind" = 'category') = ("chat_rooms"."categoryId" IS NOT NULL) AND ("chat_rooms"."kind" = 'private') = ("chat_rooms"."state" IS NOT NULL) AND ("chat_rooms"."kind" = 'private') = ("chat_rooms"."startedById" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "chatMessageId" integer;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "enableChat" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "enableChatRooms" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "chatFrom" text DEFAULT 'everyone' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_members" ADD CONSTRAINT "chat_members_roomId_chat_rooms_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_members" ADD CONSTRAINT "chat_members_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_roomId_chat_rooms_id_fk" FOREIGN KEY ("roomId") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_categoryId_categories_id_fk" FOREIGN KEY ("categoryId") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_startedById_users_id_fk" FOREIGN KEY ("startedById") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_members_user_idx" ON "chat_members" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "chat_members_unread_idx" ON "chat_members" USING btree ("userId") WHERE "chat_members"."unread" > 0;--> statement-breakpoint
CREATE INDEX "chat_messages_room_idx" ON "chat_messages" USING btree ("roomId","id");--> statement-breakpoint
CREATE INDEX "chat_messages_user_idx" ON "chat_messages" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "chat_messages_created_idx" ON "chat_messages" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "chat_messages_hidden_idx" ON "chat_messages" USING btree ("hiddenAt") WHERE "chat_messages"."hiddenAt" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_rooms_one_for_everyone" ON "chat_rooms" USING btree ("kind") WHERE "chat_rooms"."kind" = 'everyone';--> statement-breakpoint
CREATE INDEX "chat_rooms_started_idx" ON "chat_rooms" USING btree ("startedById","startedAt");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_chatMessageId_chat_messages_id_fk" FOREIGN KEY ("chatMessageId") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reports_chat_message_idx" ON "reports" USING btree ("chatMessageId");--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_once_per_chat_message" UNIQUE("reporterId","chatMessageId");--> statement-breakpoint
-- The chat's rules. Nobody writes to chat_messages but live.say, and like the rest of this schema it takes a key, never a player's id.
-- The helpers are in `public`, where the service can't call them.
CREATE FUNCTION public.live_player(connection_key text) RETURNS integer
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT l."userId" FROM public.live_connections c JOIN public.linked_accounts l ON l.id = c."linkedAccountId"
	WHERE c."keyHash" = encode(sha256(convert_to(connection_key, 'UTF8')), 'hex') AND c."expiresAt" > now() AND public.live_login_is_good(c."linkedAccountId", c."sessionHash")
$$;--> statement-breakpoint
CREATE FUNCTION public.chat_blocked(a integer, b integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT EXISTS (SELECT 1 FROM public.user_blocks u WHERE (u."blockerId" = a AND u."blockedId" = b) OR (u."blockerId" = b AND u."blockedId" = a))
$$;--> statement-breakpoint
-- who doesn't hear a player, whoever blocked whom. the service leaves them out by itself, so no page learns about a block
CREATE FUNCTION public.chat_without(player integer) RETURNS integer[]
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT ARRAY(SELECT CASE WHEN b."blockerId" = player THEN b."blockedId" ELSE b."blockerId" END FROM public.user_blocks b WHERE player IN (b."blockerId", b."blockedId"))
$$;--> statement-breakpoint
-- whether someone can start a conversation with someone
CREATE FUNCTION public.chat_lets(sender integer, receiver integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = receiver AND u.id <> sender AND NOT u."isBanned" AND NOT public.chat_blocked(sender, receiver)
		AND ((u."chatFrom" = 'everyone' AND NOT u."privacyMode") OR (u."chatFrom" <> 'nobody'
			AND EXISTS (SELECT 1 FROM public.trades t WHERE (t."user1Id" = sender AND t."user2Id" = receiver) OR (t."user1Id" = receiver AND t."user2Id" = sender)))))
$$;--> statement-breakpoint
-- a public room. one of an event closes with it. the dates of categories are in utc, without saying so
CREATE FUNCTION public.chat_is_public(room integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT EXISTS (SELECT 1 FROM public.chat_rooms r LEFT JOIN public.categories c ON c.id = r."categoryId", public.settings s
		WHERE r.id = room AND r.kind <> 'private' AND NOT r."isClosed" AND s."enableChat" AND s."enableChatRooms"
		AND (r.kind = 'everyone' OR (NOT c."isHidden" AND (c."eventStartsAt" IS NULL OR (now() AT TIME ZONE 'UTC') BETWEEN c."eventStartsAt" AND c."eventEndsAt"))))
$$;--> statement-breakpoint
-- whether a player can read a room
CREATE FUNCTION public.chat_can_read(player integer, room integer) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT public.chat_is_public(room) OR EXISTS (SELECT 1 FROM public.settings s, public.chat_rooms r
		JOIN public.chat_members me ON me."roomId" = r.id AND me."userId" = player
		JOIN public.chat_members other ON other."roomId" = r.id AND other."userId" <> player
		WHERE r.id = room AND s."enableChat" AND NOT public.chat_blocked(player, other."userId"))
$$;--> statement-breakpoint
-- one line, without what can't be seen or turns the text around, and with at most 3 accents on a letter
CREATE FUNCTION public.chat_clean(body text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
	SELECT btrim(regexp_replace(regexp_replace(regexp_replace(body, '[\s\u0085\u00a0\u2028\u2029\u3000]+', ' ', 'g'),
		'[[:cntrl:]\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]', '', 'g'), '([\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]{3})[\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]+', '\1', 'g'))
$$;--> statement-breakpoint
-- the same as hasLink in reportRules.ts, which the page uses to say so earlier. what joins emoji could hide one
CREATE FUNCTION public.chat_has_link(body text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
	SELECT normalize(regexp_replace(body, '[\u200c\u200d\ufe00-\ufe0f]', '', 'g'), NFKC) ~*
		'https?:|www\.|\y[\w-]+\.(com|net|org|br|io|me|gg|app|xyz|site|online|shop|store|link|ly|co|tv|info|club|top|dev|ru|click|live|fun|cc|vip|biz)\y'
$$;--> statement-breakpoint
-- a picture from anywhere but our two hosts can have a secret in its address, as faceOf in the site knows
CREATE FUNCTION public.chat_person(player integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT jsonb_build_object('id', u.id, 'displayName', u."displayName", 'handle', u.handle, 'face', CASE WHEN u."avatarUrl" ~ '^https://cdn\.(girae\.io|discordapp\.com)/' THEN u."avatarUrl" END)
	FROM public.users u WHERE u.id = player
$$;--> statement-breakpoint
-- what pages get
CREATE FUNCTION public.chat_message_json(message integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
	SELECT jsonb_build_object('id', m.id, 'room', m."roomId", 'ref', m.ref, 'text', m.text, 'at', m."createdAt",
		'by', public.chat_person(m."userId"),
		'offers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'imageUrl', c."imageUrl") ORDER BY o.n), '[]') FROM unnest(m.offers) WITH ORDINALITY o(id, n) JOIN public.cards c ON c.id = o.id),
		'wants', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'imageUrl', c."imageUrl") ORDER BY o.n), '[]') FROM unnest(m.wants) WITH ORDINALITY o(id, n) JOIN public.cards c ON c.id = o.id))
	FROM public.chat_messages m WHERE m.id = message
$$;--> statement-breakpoint
-- as live.look, with how many new messages there are in the conversations. the old one stays for a service that wasn't replaced yet
CREATE FUNCTION live.see(keys text[]) RETURNS TABLE (connection_key text, unread integer, newest integer, chats integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
	RETURN QUERY SELECT l.connection_key, l.unread, l.newest,
			CASE WHEN s."enableChat" THEN (SELECT least(coalesce(sum(m.unread), 0), 100)::integer FROM public.chat_members m WHERE m."userId" = public.live_player(l.connection_key) AND m.unread > 0) ELSE 0 END
		FROM live.look(keys) l, public.settings s;
END $$;--> statement-breakpoint
-- who this is, for counting people and slowing them down. no row: not a room they can be in. `counted`: pages can know how many people are there.
-- in a private one that would tell that a request was opened
CREATE FUNCTION live.enter(connection_key text, room integer) RETURNS TABLE (who integer, counted boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
	SELECT p.id, public.chat_is_public(room)
	FROM (SELECT public.live_player(connection_key) AS id) p WHERE p.id IS NOT NULL AND public.chat_can_read(p.id, room)
$$;--> statement-breakpoint
CREATE FUNCTION live.read(connection_key text, room integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
	UPDATE public.chat_members m SET unread = 0 WHERE m."roomId" = room AND m."userId" = public.live_player(connection_key) AND m.unread > 0
$$;--> statement-breakpoint
-- the message as pages get it with `without`, which is for the service, or {"refused": why}. null: the key stopped working
CREATE FUNCTION live.say(connection_key text, room integer, message_ref uuid, body text, card_offers integer[], card_wants integer[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
	player integer := public.live_player(connection_key);
	place public.chat_rooms;
	receiver integer;
	said text := public.chat_clean(body);
	shown integer[] := card_offers || card_wants;
	made integer;
	next_state text;
	starter integer;
BEGIN
	IF player IS NULL THEN RETURN NULL; END IF;
	-- one message at a time for each player, or two at once would count the same ones
	PERFORM pg_advisory_xact_lock(hashtext('chat'), player);

	SELECT m.id INTO made FROM public.chat_messages m WHERE m."roomId" = room AND m."userId" = player AND m.ref = message_ref AND m."createdAt" > now() - interval '1 day';
	IF made IS NOT NULL THEN RETURN public.chat_message_json(made) || '{"again": true}'; END IF;

	IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = player AND u."mutedUntil" > now()) THEN RETURN '{"refused": "silenced"}'; END IF;
	IF NOT public.chat_can_read(player, room) THEN RETURN '{"refused": "closed"}'; END IF;

	IF said IS NULL OR shown IS NULL OR char_length(said) > 400 OR (said = '' AND cardinality(shown) = 0) OR (said <> '' AND said !~ '[^\s\u034f\u115f\u1160\u17b4\u17b5\u180e\u200c\u200d\u2800\u3164\ufe00-\ufe0f\uffa0]')
		THEN RETURN '{"refused": "text"}'; END IF;
	IF public.chat_has_link(said) THEN RETURN '{"refused": "link"}'; END IF;

	SELECT * INTO place FROM public.chat_rooms r WHERE r.id = room;
	IF cardinality(card_offers) > 5 OR cardinality(card_wants) > 5
		OR (SELECT count(DISTINCT o) FROM unnest(shown) o) <> cardinality(shown)
		OR EXISTS (SELECT 1 FROM unnest(card_offers) o WHERE NOT EXISTS (SELECT 1 FROM public.user_cards h WHERE h."userId" = player AND h."cardId" = o AND h.count > 0))
		-- one that exists, isn't of an event nobody knows about, and belongs in the room
		OR EXISTS (SELECT 1 FROM unnest(shown) o WHERE NOT EXISTS (
			SELECT 1 FROM public.card_subcategories cs JOIN public.subcategories sc ON sc.id = cs."subcategoryId" JOIN public.categories c ON c.id = sc."categoryId"
			WHERE cs."cardId" = o AND cs."isMain" AND (c."eventVisibleFrom" IS NULL OR c."eventVisibleFrom" <= (now() AT TIME ZONE 'UTC')) AND (place."categoryId" IS NULL OR c.id = place."categoryId")))
		THEN RETURN '{"refused": "cards"}'; END IF;

	IF place.kind = 'private' THEN
		-- again, now that nobody else can change it
		SELECT * INTO place FROM public.chat_rooms r WHERE r.id = room FOR UPDATE;
		SELECT m."userId" INTO receiver FROM public.chat_members m WHERE m."roomId" = room AND m."userId" <> player;
		next_state := place.state;
		starter := place."startedById";
		IF place.state = 'new' THEN
			IF NOT public.chat_lets(player, receiver) THEN RETURN '{"refused": "closed"}'; END IF;
			IF (SELECT count(*) FROM public.chat_rooms r WHERE r."startedById" = player AND r."startedAt" > now() - interval '1 day') >= 5 THEN RETURN '{"refused": "limit"}'; END IF;
			next_state := 'asked';
			starter := player;
		ELSIF place.state <> 'open' THEN
			IF starter <> player THEN next_state := 'open';
			-- the same for both states, so nobody is told they were declined
			ELSIF (SELECT count(*) FROM public.chat_messages m WHERE m."roomId" = room AND m."userId" = player) >= 3 THEN RETURN '{"refused": "waiting"}';
			END IF;
		END IF;
		UPDATE public.chat_rooms r SET state = next_state, "startedById" = starter, "startedAt" = coalesce(r."startedAt", now()) WHERE r.id = room AND r.state <> next_state;
		IF next_state <> 'declined' THEN UPDATE public.chat_members m SET unread = m.unread + 1 WHERE m."roomId" = room AND m."userId" = receiver; END IF;
	END IF;

	INSERT INTO public.chat_messages ("roomId", "userId", text, offers, wants, ref) VALUES (room, player, said, card_offers, card_wants, message_ref) RETURNING id INTO made;
	RETURN public.chat_message_json(made) || jsonb_build_object('without', public.chat_without(player));
END $$;--> statement-breakpoint
-- who is typing, for the others in the room. null: nobody should hear. a request that wasn't accepted is one, or typing would tell that it was opened
CREATE FUNCTION live.typing(connection_key text, room integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
	SELECT jsonb_build_object('id', u.id, 'displayName', u."displayName", 'without', public.chat_without(u.id)) FROM public.users u
	WHERE u.id = public.live_player(connection_key) AND (u."mutedUntil" IS NULL OR u."mutedUntil" <= now()) AND public.chat_can_read(u.id, room)
		AND EXISTS (SELECT 1 FROM public.chat_rooms r WHERE r.id = room AND (r.state IS NULL OR r.state = 'open'))
$$;--> statement-breakpoint
-- what the staff took down just now, so open pages take it down too. only numbers
CREATE FUNCTION live.taken_down() RETURNS TABLE (room integer, message integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
	SELECT m."roomId", m.id FROM public.chat_messages m WHERE m."hiddenAt" > now() - interval '10 seconds'
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.live_player(text), public.chat_blocked(integer, integer), public.chat_without(integer), public.chat_lets(integer, integer), public.chat_is_public(integer), public.chat_can_read(integer, integer),
	public.chat_clean(text), public.chat_has_link(text), public.chat_person(integer), public.chat_message_json(integer) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA "live" FROM PUBLIC;--> statement-breakpoint
-- whoever could call the old functions can call the new ones, so nobody has to run scripts/liveUser.ts again
DO $$ DECLARE service text; BEGIN
	FOR service IN SELECT r.rolname FROM pg_proc p, aclexplode(p.proacl) a JOIN pg_roles r ON r.oid = a.grantee WHERE p.oid = 'live.look(text[])'::regprocedure AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
	LOOP EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA live TO %I', service); END LOOP;
END $$;
