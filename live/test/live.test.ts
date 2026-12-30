import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { TestFixtures, waitFor } from "../../packages/tests";
import { db } from "../../packages/database/index";
import { LiveDB } from "../../packages/database/live";
import { setUpLiveRole } from "../../packages/database/liveRole";
import { NotificationsDB } from "../../packages/database/notifications";
import { liveConnections } from "../../packages/database/schemas/notifications";
import { linkedAccounts } from "../../packages/database/schemas/users";
import { SettingsDB } from "../../packages/database/settings";
import { UsersDB } from "../../packages/database/users";

const HERE = `${import.meta.dir}/..`;
const ROLE = `girae_live_e2e_${process.pid}`;
const ORIGIN = "https://girae.io";
// the real service with the real database. needs elixir, and `mix deps.get` run once in live/
const ready = !!Bun.which("mix") && existsSync(`${HERE}/deps`);

describe.skipIf(!ready)("the live service", () => {
  const fx = new TestFixtures();
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  let service: Bun.Subprocess<"ignore", "pipe", "pipe">;
  let output: Promise<string>;

  beforeAll(async () => {
    await admin.connect();
    await setUpLiveRole(admin, ROLE, "p@ss/word");
    await SettingsDB.setLiveEnabled(true);
    const url = new URL(process.env.DATABASE_URL!);
    [url.username, url.password] = [ROLE, "p@ss/word"];
    const env = { ...process.env, MIX_ENV: "prod", LIVE_DATABASE_URL: url.href, ORIGIN, PORT: String(port) };
    service = Bun.spawn(["mix", "run", "--no-halt"], { cwd: HERE, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    output = Promise.all([new Response(service.stdout).text(), new Response(service.stderr).text()]).then(t => t.join("\n"));
    await waitFor(() => fetch(`http://localhost:${port}/health`).then(r => r.ok).catch(() => false), { timeoutMs: 90_000, intervalMs: 100, label: "the live service" });
  }, 100_000);
  afterAll(async () => {
    service?.kill("SIGKILL");
    await service?.exited;
    await SettingsDB.setLiveEnabled(false);
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = $1", [ROLE]);
    await admin.query(`DROP OWNED BY ${ROLE}`);
    await admin.query(`DROP ROLE ${ROLE}`);
    await admin.end();
    await fx.cleanup();
  });

  const player = async () => {
    const platformId = `test-live-e2e-${Bun.randomUUIDv7()}`;
    const { id } = await fx.user({ displayName: "Test Live", platform: "telegram", platformId });
    const [account] = await db.select().from(linkedAccounts).where(eq(linkedAccounts.platformId, platformId));
    return { id, platform: "telegram" as const, platformId, accountId: account!.id };
  };
  const connect = (first: string | Uint8Array | null, origin = ORIGIN) => {
    const ws = new WebSocket(`ws://localhost:${port}/live/websocket`, { headers: { origin } } as never);
    const page = { ws, got: [] as { unread: number; newest: number }[], closed: false, opened: false };
    ws.onopen = () => { page.opened = true; if (first !== null) ws.send(first); };
    ws.onmessage = ({ data }) => page.got.push(JSON.parse(data as string));
    ws.onclose = () => { page.closed = true; };
    return page;
  };
  const connections = async (accountId: number) => (await db.select().from(liveConnections).where(eq(liveConnections.linkedAccountId, accountId))).length;
  const closes = (page: { closed: boolean }) => waitFor(() => page.closed, { timeoutMs: 5000, label: "the connection to close" });

  test("tells a page how many are new, when it opens and when that changes, and nobody else", async () => {
    const [me, other] = [await player(), await player()];
    const [mine, theirs] = [connect(await LiveDB.createTicket(me)), connect(await LiveDB.createTicket(other))];
    await waitFor(() => mine.got.length && theirs.got.length, { label: "the first answers" });
    expect([mine.got, theirs.got]).toEqual([[{ unread: 0, newest: 0 }], [{ unread: 0, newest: 0 }]]);

    await NotificationsDB.add(me.id, { kind: "drawsFull", count: 24 });
    await waitFor(() => mine.got.length === 2, { timeoutMs: 3000, label: "the new one" });
    const [saved] = await NotificationsDB.list(me.id, 1);
    expect(mine.got[1]).toEqual({ unread: 1, newest: saved!.id });

    // seen in another tab
    await NotificationsDB.markRead(me.id, saved!.id);
    await waitFor(() => mine.got.length === 3, { timeoutMs: 3000, label: "zero again" });
    expect(mine.got[2]).toEqual({ unread: 0, newest: saved!.id });
    expect(theirs.got).toHaveLength(1);

    mine.ws.close();
    theirs.ws.close();
    await waitFor(async () => !(await connections(me.accountId)) && !(await connections(other.accountId)), { label: "the connections to be forgotten" });
  }, 20_000);

  test("a ticket works once, and anything else ends the connection", async () => {
    const me = await player();
    const ticket = await LiveDB.createTicket(me);
    const first = connect(ticket);
    await waitFor(() => first.got.length, { label: "the first answer" });
    const refused = [connect(ticket), connect("made up"), connect(""), connect("a\0b"), connect("x".repeat(5000)), connect("x".repeat(50_000)), connect(new Uint8Array([255, 0]))];
    await Promise.all(refused.map(closes));
    expect(refused.flatMap(p => p.got)).toEqual([]);

    // there's nothing to say after the ticket
    first.ws.send("hello");
    await closes(first);
  }, 20_000);

  test("another site can't connect, and a page that says nothing isn't kept", async () => {
    const [foreign, silent] = [connect("x", "https://evil.com"), connect(null)];
    await closes(foreign);
    expect(foreign.opened).toBe(false);
    await waitFor(() => silent.closed, { timeoutMs: 12_000, label: "the silent one to close" });
    expect(silent.opened).toBe(true);
  }, 20_000);

  test("a ban and the switch end it", async () => {
    const [me, other] = [await player(), await player()];
    const [mine, theirs] = [connect(await LiveDB.createTicket(me)), connect(await LiveDB.createTicket(other))];
    await waitFor(() => mine.got.length && theirs.got.length, { label: "the first answers" });
    await UsersDB.setBanned(me.id, true);
    await closes(mine);
    expect(theirs.closed).toBe(false);
    await SettingsDB.setLiveEnabled(false);
    await closes(theirs);
  }, 20_000);

  test("the log has no ticket, no key and no password", async () => {
    await SettingsDB.setLiveEnabled(true);
    const ticket = (await LiveDB.createTicket(await player()))!;
    const page = connect(ticket);
    await waitFor(() => page.got.length, { label: "the first answer" });
    service.kill("SIGTERM");
    await closes(page);
    const log = await output;
    expect(log).toContain("Running GiraeLive.Endpoint");
    for (const secret of [ticket, "p@ss", "p%40ss"]) expect(log).not.toContain(secret);
    expect(log).not.toMatch(/[0-9a-f]{64}/);
  }, 20_000);
});
