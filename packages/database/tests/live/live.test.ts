import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { Client } from "pg";
import { TestFixtures, caught } from "@girae/tests";
import { db } from "../../index";
import { LiveDB, LIVE_TICKET_SECONDS } from "../../live";
import { setUpLiveRole, whatLiveRoleReaches } from "../../liveRole";
import { PlayerSessionsDB } from "../../playerSessions";
import { NotificationsDB } from "../../notifications";
import { liveConnections, liveTickets } from "../../schemas/notifications";
import { linkedAccounts, playerSessions } from "../../schemas/users";
import { SettingsDB } from "../../settings";
import { UsersDB } from "../../users";

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
const ROLE = `girae_live_test_${process.pid}`;

describe("the live service's side of the database", () => {
  const fx = new TestFixtures();
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  // connected as the service, with nothing but its own password
  let live: Client;

  const asService = () => {
    const url = new URL(process.env.DATABASE_URL!);
    [url.username, url.password] = [ROLE, "pass'word\\"];
    return new Client({ connectionString: url.href });
  };

  beforeAll(async () => {
    await admin.connect();
    await setUpLiveRole(admin, ROLE, "first");
    await setUpLiveRole(admin, ROLE, "pass'word\\");
    live = asService();
    await live.connect();
  });
  beforeEach(() => SettingsDB.setLiveEnabled(true));
  afterEach(() => SettingsDB.setLiveEnabled(false));
  afterAll(async () => {
    await live.end();
    await admin.query(`DROP OWNED BY ${ROLE}`);
    await admin.query(`DROP ROLE ${ROLE}`);
    await admin.end();
    await fx.cleanup();
  });

  const player = async (displayName = "Test Live") => {
    const platformId = `test-live-${Bun.randomUUIDv7()}`;
    const { id } = await fx.user({ displayName, platform: "telegram", platformId });
    const [account] = await db.select().from(linkedAccounts).where(eq(linkedAccounts.platformId, platformId));
    return { id, platform: "telegram" as const, platformId, accountId: account!.id };
  };
  type Player = Awaited<ReturnType<typeof player>>;
  const signIn = async (p: Player) => (await PlayerSessionsDB.create(p.platform, p.platformId))!;
  const open = async (ticket: string | null) => (await live.query("SELECT live.open($1) AS key", [ticket])).rows[0].key as string | null;
  const connect = async (p: Player, session?: string) => (await open(await LiveDB.createTicket(p, session)))!;
  const look = async (...keys: string[]) => (await live.query<{ connection_key: string; unread: number; newest: number }>("SELECT * FROM live.look($1)", [keys])).rows;
  // the ones it says nothing about stopped working
  const ended = async (...keys: string[]) => {
    const working = (await look(...keys)).map(r => r.connection_key);
    return keys.filter(k => !working.includes(k)).sort();
  };

  // the code it was refused with. always undone: the day this fails, it must not empty someone's database
  const refused = async (query: string) => {
    await live.query("BEGIN");
    try {
      await live.query(query);
    } catch (e) {
      return (e as { code: string }).code;
    } finally {
      await live.query("ROLLBACK");
    }
  };

  describe("its database user", () => {
    test("reaches nothing but the functions", async () => {
      expect(await whatLiveRoleReaches(admin, ROLE)).toEqual([]);
    });

    test("is told when someone leaves a door open", async () => {
      await admin.query("BEGIN");
      await admin.query("GRANT SELECT ON users TO PUBLIC");
      await admin.query('GRANT UPDATE ("coins") ON users TO PUBLIC');
      await admin.query("GRANT CREATE ON SCHEMA public TO PUBLIC");
      await admin.query("CREATE FUNCTION public.test_live_door() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'");
      await admin.query(`ALTER ROLE ${ROLE} CREATEDB`);
      await admin.query(`GRANT pg_read_all_data TO ${ROLE}`);
      const reaches = await whatLiveRoleReaches(admin, ROLE);
      await admin.query("ROLLBACK");
      expect(reaches.join()).toContain("powers over the whole server");
      expect(reaches.join()).toContain("the powers of pg_read_all_data");
      expect(reaches.join()).toContain("table users");
      expect(reaches.join()).toContain("creating things in public");
      expect(reaches.join()).toContain("test_live_door()");
    });

    test("can't read or change any table, the new ones included", async () => {
      const { rows } = await admin.query<{ t: string }>("SELECT format('%I.%I', schemaname, tablename) AS t FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')");
      expect(rows.length).toBeGreaterThan(40);
      for (const { t } of rows) {
        for (const query of [`SELECT 1 FROM ${t} LIMIT 1`, `DELETE FROM ${t}`, `INSERT INTO ${t} DEFAULT VALUES`, `TRUNCATE ${t}`]) {
          expect(await refused(query), query).toBe("42501");
        }
      }
    });

    test("can't become someone else, make tables or use what only the functions use", async () => {
      for (const query of [
        "SET ROLE pg_read_all_data", `SET ROLE ${admin.escapeIdentifier(decodeURIComponent(new URL(process.env.DATABASE_URL!).username))}`, "CREATE TABLE public.test_live (a int)", "CREATE SCHEMA test_live", "CREATE ROLE test_live",
        "COPY (SELECT 1) TO PROGRAM 'true'", "SELECT pg_read_file('/etc/passwd')", "SELECT public.live_login_is_good(1, NULL)", "SELECT public.live_player('x')", "SELECT public.chat_person(1)", "SELECT public.chat_message_json(1)", "SELECT public.chat_can_read(1, 1)",
        "CREATE OR REPLACE FUNCTION live.close(connection_key text) RETURNS void LANGUAGE sql AS ''",
      ]) expect(await refused(query), query).toBe("42501");
    });

    test("has exactly these functions, each safe to run as its owner", async () => {
      const { rows } = await admin.query(`
        SELECT p.oid::regprocedure::text AS f, p.prosecdef, p.proconfig, has_function_privilege('public', p.oid, 'EXECUTE') AS everyone
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'live'`);
      // none takes a player's id. one that did would let the service pick who to be
      expect(rows.map(r => r.f).sort()).toEqual([
        "live.close(text)", "live.enter(text,integer)", "live.look(text[])", "live.open(text)", "live.read(text,integer)",
        "live.say(text,integer,uuid,text,integer[],integer[])", "live.see(text[])", "live.taken_down()", "live.typing(text,integer)",
      ]);
      for (const f of rows) expect(f).toMatchObject({ prosecdef: true, proconfig: ['search_path=""'], everyone: false });
    });

    test("can't put a table of its own in the place of a real one", async () => {
      const one = asService();
      await one.connect();
      try {
        const p = await player();
        const key = await connect(p);
        await one.query(`CREATE TEMP TABLE live_connections ("keyHash" text, "linkedAccountId" int, "sessionHash" text, "expiresAt" timestamptz, "createdAt" timestamptz)`);
        await one.query("CREATE TEMP TABLE settings (\"enableLive\" boolean)");
        await one.query("SET search_path = pg_temp, public");
        await one.query("INSERT INTO pg_temp.live_connections VALUES ($1, $2, NULL, now() + interval '1 day', now())", [hashOf("mine"), p.accountId]);
        expect((await one.query("SELECT connection_key FROM live.look($1)", [["mine", key]])).rows).toEqual([{ connection_key: key }]);
      } finally {
        await one.end();
      }
    });
  });

  describe("a ticket", () => {
    test("becomes a key once", async () => {
      const ticket = await LiveDB.createTicket(await player());
      const key = (await open(ticket))!;
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(await open(ticket)).toBeNull();
      expect(await ended(key)).toEqual([]);
    });

    test("used by many at once, lets one in", async () => {
      const ticket = await LiveDB.createTicket(await player());
      const clients = await Promise.all(Array.from({ length: 6 }, async () => { const c = asService(); await c.connect(); return c; }));
      const results = await Promise.all(clients.map(c => c.query("SELECT live.open($1) AS key", [ticket])));
      await Promise.all(clients.map(c => c.end()));
      expect(results.filter(r => r.rows[0].key)).toHaveLength(1);
    });

    test("doesn't open late, and what is in the table doesn't open anything", async () => {
      const p = await player();
      const ticket = (await LiveDB.createTicket(p))!;
      const [row] = await db.select().from(liveTickets).where(eq(liveTickets.linkedAccountId, p.accountId));
      expect(row!.tokenHash).toBe(hashOf(ticket));
      expect(row!.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(LIVE_TICKET_SECONDS * 1000 + 1000);
      for (const wrong of [row!.tokenHash, "", null, "x".repeat(100_000), `${ticket}x`, "' OR true --", "é😀"]) expect(await open(wrong)).toBeNull();
      await db.update(liveTickets).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(liveTickets.tokenHash, row!.tokenHash));
      expect(await open(ticket)).toBeNull();
    });

    test("needs the login it was made with, and that login has to be that player's", async () => {
      const [p, other] = [await player(), await player()];
      const session = await signIn(p);
      expect(await LiveDB.createTicket(other, session)).toBeNull();
      expect(await LiveDB.createTicket(p, "not a session")).toBeNull();
      expect(await LiveDB.createTicket({ platform: "discord", platformId: p.platformId })).toBeNull();
      const ticket = (await LiveDB.createTicket(p, session))!;
      await PlayerSessionsDB.end(session);
      expect(await open(ticket)).toBeNull();
    });

    test("doesn't open for someone banned, or while it's off", async () => {
      const p = await player();
      const [banned, off] = [await LiveDB.createTicket(p), await LiveDB.createTicket(p)];
      await UsersDB.setBanned(p.id, true);
      expect(await open(banned)).toBeNull();
      await UsersDB.setBanned(p.id, false);
      await SettingsDB.setLiveEnabled(false);
      expect(await open(off)).toBeNull();
    });

    test("there are only so many at a time, and old ones don't count", async () => {
      const p = await player();
      const made = [];
      for (let i = 0; i < 12; i++) made.push(await LiveDB.createTicket(p));
      expect(made.filter(Boolean)).toHaveLength(10);
      await db.update(liveTickets).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(liveTickets.linkedAccountId, p.accountId));
      expect(await LiveDB.createTicket(p)).not.toBeNull();
      expect(await db.$count(liveTickets, eq(liveTickets.linkedAccountId, p.accountId))).toBe(1);
    });
  });

  describe("a connection ends", () => {
    test("when they sign out of that login, and not another", async () => {
      const p = await player();
      const [a, b] = [await signIn(p), await signIn(p)];
      const [ka, kb] = [await connect(p, a), await connect(p, b)];
      await PlayerSessionsDB.end(a);
      expect(await ended(ka, kb)).toEqual([ka]);
      await PlayerSessionsDB.endAll(p.id);
      expect(await ended(ka, kb)).toEqual([ka, kb].sort());
    });

    test("when the login gets too old", async () => {
      const p = await player();
      const session = await signIn(p);
      const key = await connect(p, session);
      await db.update(playerSessions).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(playerSessions.tokenHash, hashOf(session)));
      expect(await ended(key)).toEqual([key]);
    });

    test("when they are banned, when it's closed, and when everything is turned off", async () => {
      const [p, q] = [await player(), await player()];
      const [kp, kq] = [await connect(p), await connect(q)];
      await UsersDB.setBanned(p.id, true);
      expect(await ended(kp, kq)).toEqual([kp]);
      await SettingsDB.setLiveEnabled(false);
      expect(await ended(kq)).toEqual([kq]);
      await SettingsDB.setLiveEnabled(true);
      expect(await ended(kq)).toEqual([]);
      await live.query("SELECT live.close($1)", [kq]);
      expect(await ended(kq)).toEqual([kq]);
    });

    test("for the oldest, when a sixth one opens", async () => {
      const p = await player();
      const keys: string[] = [];
      for (let i = 0; i < 7; i++) keys.push(await connect(p));
      expect(await ended(...keys)).toEqual(keys.slice(0, 2).sort());
      expect(await db.$count(liveConnections, eq(liveConnections.linkedAccountId, p.accountId))).toBe(5);
    });

    test("for none of the five that open at once", async () => {
      const p = await player();
      const clients = await Promise.all(Array.from({ length: 8 }, async () => { const c = asService(); await c.connect(); return c; }));
      const tickets = await Promise.all(clients.map(() => LiveDB.createTicket(p)));
      const opened = await Promise.all(clients.map((c, i) => c.query("SELECT live.open($1) AS key", [tickets[i]])));
      await Promise.all(clients.map(c => c.end()));
      expect(opened.every(r => r.rows[0].key)).toBe(true);
      expect(await db.$count(liveConnections, eq(liveConnections.linkedAccountId, p.accountId))).toBe(5);
    });

    test("and one nobody opened never worked", async () => {
      const made = ["a".repeat(64), "", hashOf("x")];
      expect(await ended(...made)).toEqual([...made].sort());
      expect(((await caught(ended(...Array(1001).fill("x")))) as Error).message).toContain("too many keys");
    });
  });

  test("after /link the connection is the account that stayed, like the login is", async () => {
    const [main, gone] = [await player("Test Live Main"), await player("Test Live Gone")];
    const session = await signIn(gone);
    const key = await connect(gone, session);
    expect(await UsersDB.mergeUsers(main.id, gone.id)).toBe("ok");
    expect(await ended(key)).toEqual([]);
    await NotificationsDB.add(main.id, { kind: "cardsHeld" });
    expect((await look(key))[0]!.unread).toBe(1);
  });

  test("what is old is deleted at night", async () => {
    const p = await player();
    const key = await connect(p);
    await LiveDB.createTicket(p);
    const kept = await connect(await player());
    await db.update(liveConnections).set({ expiresAt: sql`now()` }).where(eq(liveConnections.keyHash, hashOf(key)));
    await db.update(liveTickets).set({ expiresAt: sql`now()` }).where(eq(liveTickets.linkedAccountId, p.accountId));
    await LiveDB.purge();
    expect(await db.$count(liveConnections, inArray(liveConnections.keyHash, [hashOf(key), hashOf(kept)]))).toBe(1);
    expect(await db.$count(liveTickets, eq(liveTickets.linkedAccountId, p.accountId))).toBe(0);
  });

  test("a connection hears how many are new and the newest id, of its own player and nothing else", async () => {
    const [p, other] = [await player(), await player()];
    const [key, quiet] = [await connect(p), await connect(other)];
    const ids = [await NotificationsDB.add(p.id, { kind: "givenCoins", count: 5 }), await NotificationsDB.add(p.id, { kind: "cardsHeld" })];
    expect(await look(key, quiet)).toEqual([{ connection_key: key, unread: 2, newest: ids[1]! }, { connection_key: quiet, unread: 0, newest: 0 }]);
    await NotificationsDB.markRead(p.id, ids[1]!);
    expect(await look(key)).toEqual([{ connection_key: key, unread: 0, newest: ids[1]! }]);
  });
});
