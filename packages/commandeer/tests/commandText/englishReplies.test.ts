import { DiscotecaDB } from "@girae/database/discoteca";
import { dmUser } from "../../services/users/dm";
import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor } from "@girae/tests";
import { DBOS } from "@dbos-inc/dbos-sdk";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { subcategoryGoals, userCards } from "@girae/database/schemas/cards";
import { CardsDB } from "@girae/database/cards";
import { eq } from "drizzle-orm";
import { findCommand, findPage, findQuickView } from "../../loaders/commands";
import { resolveCommandArguments } from "../../services/commandArguments";
import { CommandArgumentType } from "@girae/common/commands";

const { CATEGORIES } = await import("../../commands/main/commands");

const plain = (m: (typeof sentMessages)[number]) =>
  String(m.text ?? m.caption ?? "").replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replace(/<\/?strong>/g, "**").replace(/<\/?code>/g, "`");

describe("the replies of the translated commands, in english", () => {
  const fx = new TestFixtures();
  const authorId = `test-english-${Date.now()}`;
  let userId: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test English", platform: "telegram", platformId: authorId, language: "en" })).id;
    fx.onCleanup(async () => { await db.delete(subcategoryGoals).where(eq(subcategoryGoals.userId, userId)); });
  });
  afterAll(() => fx.cleanup());

  // `parsed` is what the command gets besides ctx, already resolved
  async function send(name: string, args: string[], expected: string, parsed?: unknown) {
    const { module } = findCommand(name)!;
    const ctx = fakeCtx({ name, args, authorId, platform: "telegram", locale: "en", chatId: authorId });
    if (module.info.useWorkflow) await (await (DBOS.startWorkflow(module, { workflowID: ctx.workflowIDToBeAssigned }) as any).execute(ctx, parsed)).getResult();
    else await (module as any).execute(ctx, parsed);
    await waitFor(() => sentMessages.some(m => plain(m).includes(expected)), { timeoutMs: 3000, label: `"${expected}" from /${name}` });
  }

  test("the money commands", async () => {
    await send("balance", [], "Tester's finances");
    await send("receita", [], "Giraê's Revenue Service");
    await send("daily", [], "in a row");
    await send("daily", [], "You've already collected your daily today");
    await send("pix", [authorId, "5000"], "You can't send a pix to yourself", { target: authorId, amountRaw: "5000" });
    await send("pix", [authorId], "Usage:", { target: authorId });
  });

  test("the draw commands", async () => {
    await send("quero", [], "Favorite collections");
    await send("favgenero", [], "Favorite genres");
    await send("quero", ["zzzznothing"], "I couldn't find a collection with that name");
    await send("girarauto", [], "/girarauto <amount|*|all> [category|discoteca|albums|singles]");
    await send("girarauto", ["5"], "You don't have any favorites yet");
    await send("clear", [], "You don't have a pending draw, trade or upload");
    await db.update(users).set({ usedDraws: 24, maxDraws: 24 }).where(eq(users.id, userId));
    await send("girar", [], "You'll get more");
  });

  test("the card commands", async () => {
    const categoryId = (await fx.category({ name: "Test English Category" })).id;
    const subcategoryId = (await fx.subcategory({ categoryId, name: "Test English Collection" })).id;
    const cardId = (await fx.card({ name: "Test English Card", subcategoryId })).id;
    const page = async (name: string, arg: string) => {
      const { module, methodName } = findPage(name)!;
      return (await (module as any)[methodName](arg, 0, authorId, "telegram", authorId)).content as string;
    };

    await send("cts", [], "You don't have any cards yet");
    await send("cards", [], "See your cards here");
    await send("cols", [], "See your progress here");
    await send("cativeiros", [], "You don't have enough copies of any card");
    await send("duplicados", [], "You don't have any duplicate cards");

    fx.onCleanup(async () => { await db.delete(userCards).where(eq(userCards.userId, userId)); });
    await CardsDB.addUserCard(userId, cardId, 1);
    await CardsDB.addUserCard(userId, cardId, 1);

    expect(await page("cts", "")).toContain("**Test English**'s cards");
    expect(await page("duplicados", String(userId))).toContain("`1` duplicate card.");
    expect(await page("cat", String(categoryId))).toContain("Collections in total: `1`");
    const collection = await page("clc", `16:${subcategoryId}`);
    expect(collection).toContain("`1` of **1** cards in your collection");
    expect(collection).toContain("Showing only cards **that you have and that you have extras of** (`1` found)");
    expect(await page("clcimg", `:${subcategoryId}`)).toContain("Card `1` of **1**");
    expect(await page("cardsearch", "Test English Card")).toContain("Use the ID to pick one.");

    const info = findQuickView("cardinfo")!;
    expect(await (info.module as any)[info.methodName](String(cardId), authorId, "telegram")).toContain("1 person has this card");
  });

  test("the trade commands, for cards and for the discoteca", async () => {
    const other = `test-english-other-${Date.now()}`;
    await fx.user({ displayName: "Outra Pessoa", platform: "telegram", platformId: other });
    const card = await fx.card({ name: "Test English Trade" });
    const entry = await fx.discotecaEntry({ name: "Test English Song" });
    const collection = { id: card.id, name: "Test Collection" };

    await send("trade", [], "You can't trade cards with yourself", { target: authorId });
    await send("tradedisco", [], "You can't trade items with yourself", { target: authorId });
    await send("strade", [], "You don't have **Test English Trade** to trade", { target: other, myCard: card, theirCard: card });
    await send("add", ["1"], "You're not in a card trade");
    await send("removedisco", ["1"], "You're not in a Discoteca trade");
    await send("add", [], "/add <card name or ID>");
    await send("doar", [], "You can't give cards to yourself", { target: authorId, cardsRaw: "1" });
    await send("doardisco", [], "You don't have any albums or singles to give away", { target: other, entriesRaw: "*" });
    await send("doarclc", [], "You don't have any cards from the **Test Collection** collection", { target: other, subcategory: { ...collection, id: -1 } });
    await send("troco", [], "You don't have any of those cards", { cardsRaw: String(card.id) });
    await send("naotrocodisco", [], "You don't have any of those items", { entriesRaw: String(entry.id) });
    await send("trococat", [], "You don't have any cards from **Test Collection**", { subcategory: { ...collection, id: -1 } });
    await send("troco", [], "**Test English**'s cards for trade", {});
    await send("autotroca", [], "From now on, new cards arrive");
  });

  test("the wish lists, for cards and for the discoteca", async () => {
    const other = `test-english-wisher-${Date.now()}`;
    await fx.user({ displayName: "Outra Pessoa", platform: "telegram", platformId: other });
    const collection = await fx.subcategory({ categoryId: (await fx.category({ name: `Test English ${authorId}` })).id, name: `Test English ${authorId}` });
    const cards = [];
    for (const name of ["Test English Wish A", "Test English Wish B"]) cards.push(await fx.card({ name, subcategoryId: collection.id }));
    const entry = await fx.discotecaEntry({ name: "Test English Wish Song" });
    const subcategory = { id: collection.id, name: "Test Collection" };

    await send("wish", [], "The wish list is empty");
    await send("wish", [String(cards[0]!.id)], "**Test English Wish A** is now on your wish list");
    await send("wish", [], "`1` card on the list");
    await send("wishfaltanteclc", [], "I added **1** card you're missing from the **Test Collection**", { subcategory });
    await send("wlcat", [], "**Test Collection** is off your wish list", { subcategory });
    await send("wlcat", [], "**Test Collection** is now on your wish list (`2`)", { subcategory });
    await send("cwl", [], "💔 **Removed:**", { cardsRaw: cards.map(c => c.id).join(" ") });
    await send("cwl", [], "None of that was on your wish list", { cardsRaw: String(cards[0]!.id) });
    await send("cwl", [], "Your wish list is already empty", {});
    await send("wishdisco", [String(entry.id)], "**Test English Wish Song** is now on your wish list");
    await send("wishdisco", [], "Discoteca wish list");
    await send("compare", [], "You have nothing up for trade that", { target: other });
    await send("compare", [], "You can't compare your wish list with yourself", { target: authorId });
  });

  test("the store and auction commands", async () => {
    const card = await fx.card({ name: "Test English Auction" });
    const item = await fx.storeItem({ title: `Test English Item ${authorId}`, type: "background", price: 1_000_000_000 });

    await send("loja", [], "See Giraê's store here");
    await send("inv", [], "See your inventory here");
    await send("bg", [], "Wallpaper store", {});
    await send("sticker", [], "Sticker store", {});
    await send("comprar", [], "You don't have enough coins", { itemId: item.id });
    await send("comprar", [], "I couldn't find that item in the store", { itemId: -1 });
    await send("reembolsar", [], "None of your purchases can be refunded", {});
    await send("leilao", [], "See the auctions here", {});
    await send("leilao", [], "/leilao criar <card ID or name>", { rest: "criar" });
    await send("leilao", [], "Auction not found", { rest: "999999999" });
    await send("leilao", [], "You have no open auctions to cancel", { rest: "cancelar" });
    await send("leilao", [], "Cards **Test English** wants to see", { rest: "wish" });
    await send("leilao", [], "I'll tell you as soon as", { rest: `wish ${card.id}` });
  });

  test("the profile commands", async () => {
    const card = { id: -1, name: "Test English Card" };
    await send("profile", [], "**Coins** - ", {});
    await send("profile", [], "Have they ever used the bot?", { target: "nobody-at-all" });
    await send("bio", [], "Your new bio", { bio: "hello" });
    await send("favcolor", [], "is now your favorite color", { color: "#ff0000" });
    await send("favcard", [], "you don't have that card yet", { card });
    await send("favalbum", [], "you don't have that album yet", { album: card });
    await send("favsingle", [], "you don't have that single yet", { single: card });
    await send("rep", [], "You can't give reputation to yourself", { target: authorId });
    await send("rank", [], "Usage: `/rank");
    await send("privacy", [], "Private mode is on!");
    await send("privacy", [], "Private mode is off!");
  });

  test("the discoteca and bot commands", async () => {
    const entry = await fx.discotecaEntry({ name: "Test English Album", type: "album" });
    await send("disco", [], "You haven't drawn anything from the Discoteca yet", {});
    await send("disco", [], "I couldn't find that artist", { query: "zzzznothing" });
    await send("albuns", [], "Discoteca albums:", {});
    await send("albuns", [], "no genre set", { query: await DiscotecaDB.getEntryWithDetails(entry.id) });
    await send("singles", [], "Discoteca singles:", {});
    await send("generos", [], "Discoteca genres:", {});
    await send("venderdisco", [], "You don't have enough copies of those albums or singles", { ids: "1" });
    await send("start", [], "Welcome to Giraê!", {});
    await send("start", [], "First time here?", { payload: "something-unknown" });
    await send("commands", [], "Giraê's commands");
    await send("link", ["ZZZZZZ"], "That code is wrong or has expired");
    await send("ping", [], "**Bot status**");
  });

  test("a DM is in the language of who receives it", async () => {
    await dmUser(userId, 'saved', ({ t }) => t.auction.dm.watched);
    await waitFor(() => sentMessages.some(m => plain(m).includes("Card up for auction!")), { timeoutMs: 3000, label: "the DM in english" });
  });

  test("the errors of arguments", async () => {
    const ctx = fakeCtx({ name: "card", args: ["-1"], authorId, platform: "telegram", locale: "en", chatId: authorId });
    expect(await resolveCommandArguments([{ name: "card", type: CommandArgumentType.CARD }], ctx, { name: "card" })).toBeNull();
    await waitFor(() => sentMessages.some(m => plain(m).includes("I couldn't find a card with that ID")), { timeoutMs: 3000, label: "the card error" });
  });
});

test("public commands have no portuguese left in the code", async () => {
  const names = CATEGORIES.flatMap(c => c.commands);
  const left: string[] = [];
  const files = await Array.fromAsync(new Bun.Glob("commands/**/*.ts").scan(`${import.meta.dir}/../..`));
  for (const name of names) {
    const file = files.find(f => f.endsWith(`/${name}.ts`))!;
    const lines = (await Bun.file(`${import.meta.dir}/../../${file}`).text()).split("\n");
    // names of commands and languages stay, and so does what only the staff reads (end those lines with `// staff`)
    left.push(...lines.filter(l => /[áàâãéêíóôõúç]/i.test(l) && !/aliases:|^\s*\/\/|\/\/ staff$|const NAMES|@CommandArgument|rarityName ===|name: '\w+', type: CommandArgumentType/.test(l)).map(l => `${file}: ${l.trim()}`));
  }
  expect(left).toEqual([]);
});
