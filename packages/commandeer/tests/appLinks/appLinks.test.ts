import { test, expect, describe, beforeAll, beforeEach, afterEach, afterAll } from "bun:test";
import { createRestManager } from "@discordeno/rest";
import { and, eq, inArray } from "drizzle-orm";
import { TestFixtures, bootstrapCommandeerWorkers, fakeCtx, seedStorefront, waitFor } from "@girae/tests";
import { discordResponseQueue } from "@girae/common/queue";
import { CardsDB } from "@girae/database/cards";
import { db } from "@girae/database/index";
import { userCards, wishlist } from "@girae/database/schemas/cards";
import { folders } from "@girae/database/schemas/folders";
import { FoldersDB } from "@girae/database/folders";
import { TradeMarketDB } from "@girae/database/tradeMarket";
import { drainTradeOutboxes } from "../../services/trade/market";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";
import CardsLinkCommand from "../../commands/misc/cards";
import ColsLinkCommand from "../../commands/misc/cols";
import InventoryLinkCommand from "../../commands/misc/inv";
import LojaLinkCommand from "../../commands/misc/loja";
import LeilaoCommand from "../../commands/cards/leilao";
import PastaCommand from "../../commands/cards/pasta";
import TrocasCommand from "../../commands/cards/trocas";
import { appLink, hasApp, type AppScreen } from "../../services/botInfo";
import { buildApplicationCommands, buildGlobalCommands } from "../../services/discordCommands";
import { sendWishesOnSale } from "../../services/cards/storeAlert";

const APP = "100000000000000001";
const KEYS = ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_ACTIVITY"] as const;
const SETUPS = {
  off: {},
  browser: { DISCORD_CLIENT_ID: APP, DISCORD_CLIENT_SECRET: "s" },
  activity: { DISCORD_CLIENT_ID: APP, DISCORD_CLIENT_SECRET: "s", DISCORD_ACTIVITY: "1" },
} as const;
const saved = KEYS.map(key => process.env[key]);

function setUp(name: keyof typeof SETUPS) {
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, SETUPS[name]);
}

afterAll(() => KEYS.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i] }));

describe("appLink", () => {
  const screens: [AppScreen, string, string][] = [
    ["colecoes", "cols", "tab=colecoes"],
    ["inventario", "inventory", "tab=inventario"],
    ["loja", "store", "tab=loja"],
    ["leilao", "leilao", "tab=leilao"],
    ["trocas", "cards?startapp=trocas", "id=trocas"],
    ["pastas", "cards?startapp=pastas", "id=pastas"],
    ["troca_12", "cards?startapp=troca_12", "id=troca_12"],
    [4821, "cards?startapp=4821", "id=4821"],
  ];
  for (const [screen, onTelegram, inBrowser] of screens) {
    test(`${screen}`, async () => {
      for (const setup of ["off", "browser", "activity"] as const) {
        setUp(setup);
        expect(await appLink("telegram", screen)).toBe(`https://t.me/test-bot/${onTelegram}`);
      }
      setUp("off");
      expect(await appLink("discord", screen)).toBe(`https://t.me/test-bot/${onTelegram}`);
      setUp("browser");
      expect(await appLink("discord", screen)).toBe(`https://girae.io/app?${inBrowser}`);
      setUp("activity");
      expect(await appLink("discord", screen)).toBe(`https://discord.com/activities/${APP}?custom_id=${screen}`);
    });
  }

  test("discord has the app only once its sign-in is set up", () => {
    setUp("off");
    expect([hasApp("telegram"), hasApp("discord")]).toEqual([true, false]);
    setUp("browser");
    expect([hasApp("telegram"), hasApp("discord")]).toEqual([true, true]);
  });
});

describe("the entry point command", () => {
  test("only goes out when activities are on, and never in a server's list", () => {
    for (const setup of ["off", "browser"] as const) {
      setUp(setup);
      expect(buildGlobalCommands()).toEqual(buildApplicationCommands());
    }
    setUp("activity");
    expect(buildGlobalCommands().at(-1)).toMatchObject({ name: "launch", type: 4, handler: 2 });
    expect(JSON.stringify(buildApplicationCommands())).not.toContain('"launch"');
  });

  test("reaches discord with its type and handler", async () => {
    setUp("activity");
    const rest = createRestManager({ token: "MQ.local.local", applicationId: 1n });
    let sent: any[] = [];
    rest.put = (async (_route: string, options: any) => {
      sent = rest.changeToDiscordFormat(options.body);
      return [];
    }) as any;
    await rest.upsertGlobalApplicationCommands(buildGlobalCommands());
    expect(sent.at(-1)).toMatchObject({ name: "launch", type: 4, handler: 2, integration_types: [0, 1] });
  });
});

describe("what discord players are sent", () => {
  const fx = new TestFixtures();
  const platformId = String(9_400_000_000_000_000_001n + BigInt(Math.floor(Math.random() * 1e12)));
  let userId: number;
  let marketWasOpen: boolean;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test App Links", platform: "discord", platformId })).id;
    const made = await FoldersDB.create(userId, { name: "bichos" });
    if (!made.ok) throw new Error(made.reason);
    fx.onCleanup(async () => { await db.delete(folders).where(eq(folders.userId, userId)); });
    marketWasOpen = await SettingsDB.isTradeMarketEnabled();
    await SettingsDB.setTradeMarketEnabled(true);
  });
  afterAll(async () => {
    await SettingsDB.setTradeMarketEnabled(marketWasOpen);
    await fx.cleanup();
  });

  // nothing fakes discord, so this reads what was queued for the answerer
  let queued: any[];
  const realAdd = discordResponseQueue.add.bind(discordResponseQueue);
  beforeEach(() => {
    queued = [];
    (discordResponseQueue as any).add = (name: string, data: any, options: any) => {
      queued.push(data);
      // sent nowhere, but reply() still gets a job to wait on
      return realAdd(name, { ...data, platform: "none" }, options);
    };
  });
  afterEach(() => { (discordResponseQueue as any).add = realAdd; });

  const run = async (command: { execute: Function }, name: string) => {
    await command.execute(fakeCtx({ name, authorId: platformId, platform: "discord", args: [] }), {});
    return JSON.stringify(await waitFor(() => queued.at(-1), { label: `/${name}` }));
  };
  const link = (screen: string | number) => `https://discord.com/activities/${APP}?custom_id=${screen}`;

  test("every command that opens the app opens it on discord", async () => {
    setUp("activity");
    expect(await run(CardsLinkCommand, "cards")).toContain(link(userId));
    expect(await run(ColsLinkCommand, "cols")).toContain(link("colecoes"));
    expect(await run(LojaLinkCommand, "loja")).toContain(link("loja"));
    expect(await run(InventoryLinkCommand, "inv")).toContain(link("inventario"));
    expect(await run(LeilaoCommand, "leilao")).toContain(link("leilao"));
    expect(await run(PastaCommand, "pasta")).toContain(link("pastas"));
    const market = await run(TrocasCommand, "trocas");
    expect(market).toContain(link("trocas"));
    expect(market).toContain("seu privado");
    expect(market).not.toContain("no Telegram");
  });

  test("a trade offer's last button opens that offer", async () => {
    setUp("activity");
    const from = await fx.user({ displayName: "Test App Links Offer", platform: "telegram" });
    const [mine, theirs] = [(await fx.card({ name: "Test App Link Mine" })).id, (await fx.card({ name: "Test App Link Theirs" })).id];
    await db.insert(userCards).values([
      { userId, cardId: mine, count: 1, tradable: true },
      { userId: from.id, cardId: theirs, count: 1, tradable: true },
    ]);
    fx.onCleanup(async () => { await db.delete(userCards).where(inArray(userCards.userId, [userId, from.id])); });
    const listing = await TradeMarketDB.publish(userId, { givesTroco: true, wantsWishlist: false, give: [], options: [[{ cardId: theirs, entryId: null, count: 1 }]] });
    if (!listing.ok) throw new Error(listing.reason);
    const sent = await TradeMarketDB.sendOffer(from.id, { toUserId: userId, given: [{ cardId: theirs, entryId: null, count: 1 }], picked: [{ cardId: mine, entryId: null, count: 1 }] });
    if (!sent.ok) throw new Error(sent.reason);
    await drainTradeOutboxes();
    const dm = await waitFor(() => queued.find(m => m.chatId === platformId), { label: "offer DM" });
    expect(JSON.stringify(dm)).toContain(link(`troca_${sent.offerId}`));
  });

  test("before it is set up, nothing changes", async () => {
    setUp("off");
    expect(await run(PastaCommand, "pasta")).not.toContain("pastas\"");
    const market = await run(TrocasCommand, "trocas");
    expect(market).toContain("no Telegram");
    expect(market).not.toContain("Abrir o Mercado");
  });

  test("the store alert opens the store", async () => {
    setUp("activity");
    const sale = await seedStorefront(fx);
    await CardsDB.addToWishlist(userId, sale.cardIds[0]!);
    await UsersDB.setNotifyWishInStore(userId, true);
    try {
      await sendWishesOnSale(false);
      expect(JSON.stringify(await waitFor(() => queued.find(m => m.chatId === platformId), { label: "store DM" }))).toContain(link("loja"));
    } finally {
      await UsersDB.setNotifyWishInStore(userId, false);
      await db.delete(wishlist).where(and(eq(wishlist.userId, userId), eq(wishlist.cardId, sale.cardIds[0]!)));
    }
  });
});
