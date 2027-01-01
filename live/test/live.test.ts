import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import { TestFixtures, waitFor } from "../../packages/tests";
import { db } from "../../packages/database/index";
import { BlocksDB } from "../../packages/database/blocks";
import { ChatDB, type ChatMessage } from "../../packages/database/chat";
import { LiveDB } from "../../packages/database/live";
import { setUpLiveRole } from "../../packages/database/liveRole";
import { NotificationsDB } from "../../packages/database/notifications";
import { liveConnections } from "../../packages/database/schemas/notifications";
import { linkedAccounts, users } from "../../packages/database/schemas/users";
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
    await SettingsDB.setChatEnabled(false);
    await SettingsDB.setChatRoomsEnabled(false);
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
    const page = { ws, got: [] as { unread?: number; newest?: number; chats?: number }[], closed: false, opened: false };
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
    expect([mine.got, theirs.got]).toEqual([[{ unread: 0, newest: 0, chats: 0 }], [{ unread: 0, newest: 0, chats: 0 }]]);

    await NotificationsDB.add(me.id, { kind: "drawsFull", count: 24 });
    await waitFor(() => mine.got.length === 2, { timeoutMs: 3000, label: "the new one" });
    const [saved] = await NotificationsDB.list(me.id, 1);
    expect(mine.got[1]).toEqual({ unread: 1, newest: saved!.id, chats: 0 });

    // seen in another tab
    await NotificationsDB.markRead(me.id, saved!.id);
    await waitFor(() => mine.got.length === 3, { timeoutMs: 3000, label: "zero again" });
    expect(mine.got[2]).toEqual({ unread: 0, newest: saved!.id, chats: 0 });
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

    // after the ticket it has to be something it knows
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

  type Heard = { said?: ChatMessage; refused?: string; wait?: number; room?: number; closed?: boolean; here?: number; gone?: number; chats?: number; typing?: { id: number; displayName: string }; stopped?: number };
  const heard = (page: { got: object[] }) => page.got as Heard[];
  const ask = (page: { ws: WebSocket }, what: object) => page.ws.send(JSON.stringify(what));
  const say = (page: { ws: WebSocket }, text: string, ref: string = crypto.randomUUID()) => { ask(page, { do: "say", ref, text, offers: [], wants: [] }); return ref; };
  const until = (page: { got: object[] }, is: (h: Heard) => unknown, label: string, timeoutMs = 4000) => waitFor(() => heard(page).find(is), { timeoutMs, label });
  const enter = async (who: Awaited<ReturnType<typeof player>>, room: number) => {
    const page = connect(await LiveDB.createTicket(who));
    await until(page, h => h.chats !== undefined, "the first answer");
    ask(page, { do: "enter", room });
    await until(page, h => h.room === room && !h.closed, "the room");
    return page;
  };
  const chatOn = async () => { await SettingsDB.setLiveEnabled(true); await SettingsDB.setChatEnabled(true); await SettingsDB.setChatRoomsEnabled(true); };
  const everyone = async () => (await ChatDB.rooms()).find(r => r.categoryId === null)!.id;

  test("two players talk in private, and a third can't get in", async () => {
    await chatOn();
    const [ana, leo, eva] = [await player(), await player(), await player()];
    const room = (await ChatDB.open(ana.id, leo.id))!;
    const [mine, spy, away] = [await enter(ana, room), connect(await LiveDB.createTicket(eva)), connect(await LiveDB.createTicket(leo))];
    await until(spy, h => h.chats === 0, "the third one's first answer");
    ask(spy, { do: "enter", room });
    await until(spy, h => h.room === room && h.closed, "the refusal");
    say(spy, "oi?");
    await until(spy, h => h.refused === "closed", "the second refusal");

    const ref = say(mine, "oi, troca?");
    expect((await until(mine, h => h.said, "their own message"))!.said).toMatchObject({ ref, room, text: "oi, troca?", by: { id: ana.id, displayName: "Test Live" } });
    // someone elsewhere on the site sees the number
    await until(away, h => h.chats === 1, "the number");
    ask(away, { do: "enter", room });
    await until(away, h => h.room === room, "the room");
    ask(away, { do: "read" });
    await waitFor(() => heard(away).findLast(h => h.chats !== undefined)!.chats === 0, { timeoutMs: 4000, label: "zero again" });
    say(away, "bora!");
    const sent = performance.now();
    await until(mine, h => h.said?.by.id === leo.id, "the answer");
    expect(performance.now() - sent).toBeLessThan(1000);

    // sent again after a bad connection: one message, and only who sent it hears again
    const before = heard(away).filter(h => h.said).length;
    say(mine, "oi, troca?", ref);
    await waitFor(() => heard(mine).filter(h => h.said?.ref === ref).length === 2, { label: "the same one" });
    expect((await ChatDB.messages(ana.id, room, { limit: 10 }))!.messages.map(m => m.text)).toEqual(["oi, troca?", "bora!"]);
    expect(heard(away).filter(h => h.said)).toHaveLength(before);
    expect(heard(spy).some(h => h.said)).toBe(false);
    for (const p of [mine, spy, away]) p.ws.close();
  }, 30_000);

  test("a public room: how many are there, blocks, deleting, and closing", async () => {
    await chatOn();
    const room = await everyone();
    const [ana, leo, bia] = [await player(), await player(), await player()];
    await BlocksDB.block(bia.id, ana.id);
    const pages = [await enter(ana, room), await enter(ana, room), await enter(leo, room), await enter(bia, room)];
    const [mine, , his, hers] = pages as [typeof pages[0], typeof pages[0], typeof pages[0], typeof pages[0]];
    // four pages, three people
    await until(his, h => h.here === 3, "how many are there", 7000);

    say(mine, "alguém troca?");
    const { id } = (await until(his, h => h.said, "the message"))!.said!;
    say(his, "eu!");
    await until(hers, h => h.said?.text === "eu!", "the other message");
    expect(heard(hers).some(h => h.said?.by.id === ana.id)).toBe(false);

    await ChatDB.takeDown(id);
    await until(his, h => h.gone === id, "it to go");
    await ChatDB.setClosed(room, true);
    try {
      say(his, "ainda dá?");
      await until(his, h => h.refused === "closed", "the refusal");
    } finally {
      await ChatDB.setClosed(room, false);
    }
    ask(his, { do: "leave" });
    say(mine, "oi de novo");
    await until(mine, h => h.said?.text === "oi de novo", "their own");
    await Bun.sleep(200);
    expect(heard(his).some(h => h.said?.text === "oi de novo")).toBe(false);

    // a block counts from the next message, without entering again
    ask(his, { do: "enter", room });
    await BlocksDB.block(leo.id, ana.id);
    say(mine, "depois do bloqueio");
    await until(mine, h => h.said?.text === "depois do bloqueio", "their own");
    await Bun.sleep(200);
    expect(heard(his).some(h => h.said?.text === "depois do bloqueio")).toBe(false);
    expect(heard(mine).some(h => h.said && "without" in h.said)).toBe(false);
    for (const p of pages) p.ws.close();
  }, 30_000);

  test("typing: the others are told, and told when it stops, even if the page never says so", async () => {
    await chatOn();
    const [ana, leo, bia] = [await player(), await player(), await player()];
    const room = (await ChatDB.open(ana.id, leo.id))!;
    const [mine, tab, his] = [await enter(ana, room), await enter(ana, room), await enter(leo, room)];
    const typed = (page: { got: object[] }) => heard(page).flatMap(h => h.typing ? [h.typing.id] : h.stopped ? [-h.stopped] : []);
    const times = (page: { got: object[] }, n: number, timeoutMs = 3000) => waitFor(() => typed(page).length === n, { timeoutMs, label: `${n} typing events, got ${typed(page)}` });

    // a request nobody accepted yet: neither side is told anything
    say(mine, "oi");
    await until(his, h => h.said, "the request");
    ask(mine, { do: "typing" });
    ask(his, { do: "typing" });
    await Bun.sleep(300);
    expect([typed(mine), typed(his)]).toEqual([[], []]);
    // nor how many are there, which would tell that it was opened
    await Bun.sleep(5500);
    expect([...heard(mine), ...heard(his)].some(h => h.here !== undefined)).toBe(false);
    say(his, "oi!");
    await until(mine, h => h.said?.by.id === leo.id, "the answer");

    ask(mine, { do: "typing" });
    await times(his, 1);
    expect(heard(his).at(-1)!.typing).toEqual({ id: ana.id, displayName: "Test Live" });
    ask(mine, { do: "stopped" });
    ask(mine, { do: "stopped" });
    await times(his, 2);
    // a message ends it first
    await Bun.sleep(1500);
    ask(mine, { do: "typing" });
    await times(his, 3);
    say(mine, "pronto");
    await until(his, h => h.said?.text === "pronto", "the message");
    expect(typed(his)).toEqual([ana.id, -ana.id, ana.id, -ana.id]);

    // and by itself, 6 seconds after the last one
    await Bun.sleep(1500);
    ask(mine, { do: "typing" });
    await times(his, 5);
    await Bun.sleep(3000);
    ask(mine, { do: "typing" });
    await times(his, 6);
    await Bun.sleep(4500);
    expect(typed(his)).toHaveLength(6);
    await times(his, 7);
    expect(typed(his).slice(4)).toEqual([ana.id, ana.id, -ana.id]);
    // closing the tab
    ask(mine, { do: "typing" });
    await times(his, 8);
    mine.ws.close();
    await times(his, 9);
    expect(typed(tab)).toEqual([]);

    // in a public room, not to who blocked them, nor from who is silenced
    const hall = await everyone();
    await BlocksDB.block(bia.id, leo.id);
    const [a, l, b] = [await enter(ana, hall), await enter(leo, hall), await enter(bia, hall)];
    ask(l, { do: "typing" });
    await times(a, 1);
    await db.update(users).set({ mutedUntil: new Date(Date.now() + 60_000) }).where(eq(users.id, ana.id));
    ask(a, { do: "typing" });
    ask(l, { do: "leave" });
    await times(a, 2);
    expect([typed(a), typed(b), typed(l)]).toEqual([[leo.id, -leo.id], [], []]);
    for (const p of [tab, his, a, l, b]) p.ws.close();
  }, 40_000);

  test("five in a row, then one every 3 seconds, whatever the number of tabs", async () => {
    await chatOn();
    const room = await everyone();
    const [ana, leo] = [await player(), await player()];
    const [a, b, other] = [await enter(ana, room), await enter(ana, room), await enter(leo, room)];
    for (let i = 0; i < 4; i++) { say(a, `a${i}`); say(b, `b${i}`); }
    const slow = () => [...heard(a), ...heard(b)].filter(h => h.refused === "slow");
    await waitFor(() => slow().length === 3, { label: "three refusals" });
    await waitFor(() => heard(other).filter(h => h.said).length === 5, { label: "five messages" });
    for (const { wait } of slow()) { expect(wait).toBeGreaterThan(0); expect(wait).toBeLessThanOrEqual(3000); }
    say(other, "eu posso");
    await until(other, h => h.said?.text === "eu posso", "someone else's");
    await Bun.sleep(Math.max(...slow().map(h => h.wait!)));
    say(a, "agora sim");
    await until(other, h => h.said?.text === "agora sim", "the one after waiting");
    for (const p of [a, b, other]) p.ws.close();
  }, 30_000);

  test("what it doesn't understand ends the connection, and the service keeps working", async () => {
    await chatOn();
    const room = await everyone();
    const ref = crypto.randomUUID();
    const good = { do: "say", ref, text: "oi", offers: [], wants: [] };
    const bad = [
      "{", "[]", "1", "null", JSON.stringify({ do: "enter", room: "1" }), JSON.stringify({ do: "enter", room: 2 ** 40 }), JSON.stringify({ do: "enter", room: -1 }), JSON.stringify({ do: "enter", room: 1.5 }),
      JSON.stringify({ ...good, ref: "x' OR 1=1" }), JSON.stringify({ ...good, text: 5 }), JSON.stringify({ ...good, text: "a\0b" }), JSON.stringify({ ...good, text: "x".repeat(3000) }),
      JSON.stringify({ ...good, offers: [1, 2, 3, 4, 5, 6] }), JSON.stringify({ ...good, offers: ["1"] }), JSON.stringify({ ...good, wants: { a: 1 } }), "[".repeat(5000),
    ];
    for (const batch of [bad.slice(0, 8), bad.slice(8)]) {
      await Promise.all(batch.map(async text => {
        const page = await enter(await player(), room);
        page.ws.send(text);
        await closes(page).catch(() => { throw new Error(`still open after ${text.slice(0, 80)}`); });
      }));
    }
    const page = await enter(await player(), room);
    say(page, "tudo certo");
    await until(page, h => h.said, "a normal one");
    page.ws.close();
  }, 60_000);

  test("the log has no ticket, no key and no password", async () => {
    await chatOn();
    const ticket = (await LiveDB.createTicket(await player()))!;
    const page = connect(ticket);
    await waitFor(() => page.got.length, { label: "the first answer" });
    ask(page, { do: "enter", room: await everyone() });
    say(page, "segredo de teste");
    await until(page, h => h.said, "the message");
    service.kill("SIGTERM");
    await closes(page);
    const log = await output;
    expect(log).toContain("Running GiraeLive.Endpoint");
    for (const secret of [ticket, "p@ss", "p%40ss", "segredo de teste"]) expect(log).not.toContain(secret);
    expect(log).not.toMatch(/[0-9a-f]{64}/);
  }, 20_000);
});
