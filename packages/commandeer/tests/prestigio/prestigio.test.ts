import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, sentMessages, TestFixtures, waitFor, designId } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { NotificationsDB } from "@girae/database/notifications";
import { PrestigeDB } from "@girae/database/prestige";
import { userCards } from "@girae/database/schemas/cards";
import { ascensionAccounts, ascensions } from "@girae/database/schemas/prestige";
import { users } from "@girae/database/schemas/users";
import { askCommandeer } from "@girae/common/queue/site";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";
import ProfileCommand from "../../commands/users/profile";
import RankCommand from "../../commands/users/rank";
import AscenderCommand from "../../commands/main/ascender";
import PrestigioCommand from "../../commands/main/prestigio";
import { ascendFromSite, drainAscensions } from "../../services/prestige/ascension";

type Player = { id: number; platformId: string };

describe("/ascender and /prestigio", () => {
  let fx: TestFixtures, enabled: boolean;
  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    enabled = await SettingsDB.isPrestigeEnabled();
    await SettingsDB.setPrestigeEnabled(true);
  });
  afterAll(async () => { await SettingsDB.setPrestigeEnabled(enabled); });
  beforeEach(() => { fx = new TestFixtures(); });
  afterEach(() => fx.cleanup());

  const player = async (displayName: string, values: Partial<typeof users.$inferInsert> = {}, language = 'pt'): Promise<Player> => {
    const { id, platformId } = await fx.user({ displayName, platform: 'telegram', platformId: String(7e12 + Math.floor(Math.random() * 1e12)), language });
    await db.update(users).set({ coins: 0, ...values }).where(eq(users.id, id));
    fx.onCleanup(async () => {
      await db.delete(ascensions).where(eq(ascensions.userId, id));
      await db.delete(ascensionAccounts).where(eq(ascensionAccounts.userId, id));
      await db.delete(userCards).where(eq(userCards.userId, id));
    });
    return { id, platformId };
  };
  const ctx = (who: Player, chatId = who.platformId, locale: 'pt' | 'en' = 'pt') => {
    const made = fakeCtx({ name: 'x', authorId: who.platformId, platform: 'telegram' });
    return { ...made, locale, message: { ...made.message, chat: { ...made.message.chat, id: chatId } } };
  };
  const textOf = (m: unknown) => String((m as { text?: string }).text).replace(/<\/?strong>/g, '**').replace(/<\/?code>/g, '`');
  const said = (to: string, text: string) => waitFor(() => sentMessages.find(m => String(m.chatId) === to && textOf(m).includes(text)), { label: `message with "${text}"`, timeoutMs: 3000 });
  const press = (who: Player, arg: string) => AscenderCommand.answer(arg, 0, who.platformId, 'telegram');
  const argOf = (view: { extraRows?: { arg: string }[][] }, i = 0) => view.extraRows![0]![i]!.arg;
  // the question's yes button, as sent
  const ask = async (who: Player) => {
    await AscenderCommand.confirm(ctx(who));
    const message = await said(who.platformId, 'Ascender agora');
    return /pg:ascender:0:\d+:(y[\da-z-]+)/.exec(JSON.stringify(message))![1]!;
  };
  const pair = async (theirs: Partial<typeof users.$inferInsert> = { coins: 12_300 }) => {
    const [me, alt] = [await player("Test bia", { coins: 150_000 }), await player("Test *laranja*", theirs)];
    await UsersDB.connectAccounts(me.id, alt.id);
    return { me, alt };
  };
  const coins = async ({ id }: Player) => (await UsersDB.getUserById(id))!.coins;

  test("the preview shows what counts and which accounts go, and deletes nothing", async () => {
    const { me, alt } = await pair();
    const cardId = (await fx.card({ name: `Test Card ${Bun.randomUUIDv7()}` })).id;
    await db.insert(userCards).values({ userId: me.id, cardId, count: 2 });
    await AscenderCommand.execute(ctx(me));
    const text = textOf(await said(me.platformId, 'Ascensão'));
    for (const part of ['receber **2** 🌀', '🃏 2 cards', 'Moedas: **162.300** pts', 'para 3 🌀', `\`${alt.id}\``, ': 12.300 moedas', '/ascender confirmar']) expect(text).toContain(part);
    expect(await coins(me)).toBe(150_000);
  });

  test("only in private, and only with enough points", async () => {
    const me = await player("Test pouco", { coins: 21_400 });
    const group = `-100${Date.now()}`;
    await AscenderCommand.confirm(ctx(me, group));
    await said(group, 'só funciona no privado');
    await AscenderCommand.confirm(ctx(me));
    await said(me.platformId, 'Você tem **21.400** pts');
  });

  test("alone, yes does it and tells right there, once", async () => {
    const me = await player("Test sozinho", { coins: 40_000 });
    const yes = await ask(me);
    const view = await press(me, yes);
    expect(view.content).toContain('recebeu **1** 🌀');
    expect(view.content).toContain('Sua conta voltou ao zero.');
    expect(await coins(me)).toBe(0);
    await drainAscensions();
    expect(sentMessages.filter(m => String(m.chatId) === me.platformId && textOf(m).includes('Você ascendeu'))).toEqual([]);
    // a click that runs again, by hand or after a restart, says what it did
    expect((await press(me, yes)).content).toBe(view.content);
    await AscenderCommand.confirm(ctx(me));
    await said(me.platformId, 'Você ascendeu há pouco tempo');
  });

  test("an old question or a made up button does nothing", async () => {
    const [me, stranger] = [await player("Test antigo", { coins: 40_000 }), await player("Test curioso")];
    const { me: asker, alt } = await pair();
    const waiting = await press(asker, await ask(asker));
    const cancel = argOf(waiting);
    expect((await press(me, `y1-${(Date.now() - 61 * 60_000).toString(36)}`)).content).toContain('expirou');
    for (const arg of [cancel, cancel.replace('c', 'a'), cancel.replace('c', 'd'), 'a999999999', '', 'x']) expect((await press(stranger, arg)).content).toContain('não está mais aberto');
    expect([await coins(me), await coins(asker), await coins(alt)]).toEqual([40_000, 150_000, 12_300]);
  });

  test("the other account is asked in its own chat, and the player hears when it's done", async () => {
    const { me, alt } = await pair();
    const view = await press(me, await ask(me));
    expect(view.content).toContain(`✅ \`${me.id}\``);
    expect(view.content).toContain(`⏳ \`${alt.id}\``);
    const message = await said(alt.platformId, 'quer ascender');
    expect(textOf(message)).toContain('perder **12.300** moedas');
    const [, accept] = /pg:ascender:0:\d+:(a\d+)/.exec(JSON.stringify(message))!;
    expect(await coins(me)).toBe(150_000);

    expect((await press(alt, accept!)).content).toContain('Você aceitou');
    const done = textOf(await said(me.platformId, 'Você ascendeu e recebeu **2**'));
    expect(done).toContain('Suas contas voltaram ao zero.');
    expect([await coins(me), await coins(alt)]).toEqual([0, 0]);
  });

  test("an account with no chat is asked on the site, and the request waits for it", async () => {
    const me = await player("Test bia", { coins: 150_000 });
    const alt = await fx.user({ displayName: "Test site", platform: 'web', platformId: `test-${Bun.randomUUIDv7()}` });
    await db.update(users).set({ coins: 12_300 }).where(eq(users.id, alt.id));
    await UsersDB.connectAccounts(me.id, alt.id);
    const id = Number(argOf(await press(me, await ask(me))).slice(1));
    const [saved] = await waitFor(async () => { const found = await NotificationsDB.list(alt.id, 1); return found.length ? found : null; }, { label: 'the notice' });
    expect(saved!.notice).toEqual({ kind: 'ascendAsk', by: me.id, ascensionId: id });
    expect(await PrestigeDB.getUnanswered(alt.id, [id])).toEqual([id]);

    // what the button on the site does
    await PrestigeDB.accept(alt.id, id);
    await drainAscensions();
    await said(me.platformId, 'Você ascendeu e recebeu');
    expect(await UsersDB.getUserById(me.id)).toMatchObject({ coins: 0 });
  });

  test("the last two accounts accepting at the same moment still finish it, once", async () => {
    for (let i = 0; i < 5; i++) {
      const { me, alt } = await pair();
      const third = await player("Test terceira", { coins: 7 });
      await UsersDB.connectAccounts(me.id, third.id);
      const id = argOf(await press(me, await ask(me))).slice(1);
      await Promise.all([alt, third, alt, third].map(who => press(who, `a${id}`)));
      expect(await UsersDB.getUserById(me.id)).toMatchObject({ prestige: 2, coins: 0 });
      expect([await coins(alt), await coins(third)]).toEqual([0, 0]);
    }
  });

  test("the same click running twice asks each account once", async () => {
    const { me, alt } = await pair();
    const yes = await ask(me);
    const [first, second] = await Promise.all([press(me, yes), press(me, yes)]);
    expect(first.content).toContain('Falta aceitar');
    expect(second).toEqual(first);
    expect(sentMessages.filter(m => String(m.chatId) === alt.platformId && textOf(m).includes('quer ascender'))).toHaveLength(1);
  });

  test("refusing, taking too long and changes in between are told to the player", async () => {
    const refused = await pair();
    const id = argOf(await press(refused.me, await ask(refused.me))).slice(1);
    expect((await press(refused.alt, `d${id}`)).content).toContain('Você recusou');
    await said(refused.me.platformId, 'recusou. A ascensão foi cancelada');

    const late = await pair();
    const lateId = Number(argOf(await press(late.me, await ask(late.me))).slice(1));
    await db.update(ascensions).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(ascensions.id, lateId));
    await drainAscensions();
    await said(late.me.platformId, 'não respondeu em 24 horas');

    const poorer = await pair();
    const poorerId = argOf(await press(poorer.me, await ask(poorer.me))).slice(1);
    await db.update(users).set({ coins: 30_000 }).where(eq(users.id, poorer.me.id));
    await press(poorer.alt, `a${poorerId}`);
    await said(poorer.me.platformId, 'receberia **1** 🌀 em vez de **2**');
    expect(await coins(poorer.alt)).toBe(12_300);
  });

  test("asking again shows who is missing, with the button to cancel", async () => {
    const { me } = await pair();
    await press(me, await ask(me));
    await AscenderCommand.execute(ctx(me));
    const message = await said(me.platformId, 'Falta aceitar');
    const [, cancel] = /pg:ascender:0:\d+:(c\d+)/.exec(JSON.stringify(message))!;
    expect((await press(me, cancel!)).content).toContain('foi cancelada');
    expect(await PrestigeDB.getWaiting(me.id)).toBeUndefined();
  });

  const shop = (who: Player, arg: string) => PrestigioCommand.action(arg, 0, who.platformId, 'telegram');

  test("the shop shows the next level and what it changes, in both languages", async () => {
    const me = await player("Test loja", { prestige: 9, drawLimitLevel: 1, maxDraws: 32, legendaryLevel: 3 });
    await PrestigioCommand.execute(ctx(me));
    const text = textOf(await said(me.platformId, 'Prestígio'));
    for (const part of ['Você tem **9** 🌀', '**Giros por hora**: 3 em vez de 2\n💸 8 🌀', '**Limite de giros**: 38 em vez de 32\n💸 8 🌀', '**Cards lendários**\n✅ Nível máximo', '**Cards raros**: 10% mais chance', 'aparece 3 vezes mais', '🎁 **Edgy**: Seu perfil em vídeo, desenhado à mão.\n💸 5 🌀', '🎁 **Letreiro**', '🎁 **Frase**']) expect(text).toContain(part);
    await PrestigioCommand.execute(ctx(me, me.platformId, 'en'));
    await said(me.platformId, '3 instead of 2');
  });

  test("buying asks first, and a second click on the same button buys nothing", async () => {
    const me = await player("Test compra", { prestige: 9, maxDraws: 24 });
    const question = (await shop(me, 'o-drawLimit'))!;
    expect(question.content).toContain('guardar **30** giros, em vez de 24');
    expect(question.content).toContain('Você fica com 5');
    const buy = argOf(question);
    expect((await shop(me, buy))!.content).toContain('até **30** giros.\nVocê tem **5** 🌀');
    await shop(me, buy);
    expect(await UsersDB.getUserById(me.id)).toMatchObject({ prestige: 5, maxDraws: 30, drawLimitLevel: 1 });
    expect((await shop(me, 'o-drawLimit'))!.content).toContain('Isso custa **8** 🌀, e você tem **5**');
    for (const arg of ['b-drawLimit-9', 'b-drawLimit--1', 'b-drawLimit-x', 'b-nada-0', 'b-', '']) await shop(me, arg);
  });

  test("a design asks first, is charged once and says how to go back", async () => {
    const me = await player("Test visual", { prestige: 5 });
    const id = await designId('letreiro_profile');
    // buttons from before there was more than one
    for (const arg of ['o-edgy', 'b-edgy', 'b-d1', `b-d${await designId('ficha_profile')}`]) expect((await shop(me, arg))!.content).toContain('🎁 **Letreiro**');
    const question = (await shop(me, `o-d${id}`))!;
    expect(question.content).toContain('Você fica com 2');
    // a button from when it had another price shows the shop again
    expect((await shop(me, `b-d${id}-2`))!.content).toContain('Você tem **5** 🌀');
    const bought = (await shop(me, argOf(question)))!.content;
    for (const part of ['**Letreiro** já está no seu /ppc', '/profile design', 'Você tem **2** 🌀']) expect(bought).toContain(part);
    expect((await shop(me, argOf(question)))!.content).toContain('já é seu');
    expect((await shop(me, 'x'))!.content).toContain('favorito.\n✅ Já é seu');
    expect((await UsersDB.getUserById(me.id))!.prestige).toBe(2);
  });

  test("the collection is picked with the command, after buying it", async () => {
    const me = await player("Test coleção", { prestige: 3 });
    const { id: categoryId } = await fx.category();
    const { id, name } = await fx.subcategory({ categoryId, name: `Test Sub ${Bun.randomUUIDv7()}` });
    const colecao = { id, name } as never;
    await fx.card({ name: `Test Card ${Bun.randomUUIDv7()}`, subcategoryId: id });
    await PrestigioCommand.collection(ctx(me), { colecao });
    await said(me.platformId, 'compre a **Coleção preferida**');
    expect((await shop(me, 'b-boost-0'))!.content).toContain('/prestigio coleção');
    await PrestigioCommand.collection(ctx(me), { colecao });
    await said(me.platformId, 'agora aparece 3 vezes mais');
    expect((await UsersDB.getUserById(me.id))!.boostedSubcategoryId).toBe(id);
  });

  test("/profile and /rank show it, but only while it is on", async () => {
    const me = await player("Test ranking", { prestige: 888_888_888 });
    const view = async () => {
      sentMessages.length = 0;
      await ProfileCommand.execute(ctx(me), {});
      await waitFor(() => sentMessages.length > 0);
      const sent = sentMessages[0]!;
      return { profile: String(sent.caption ?? sent.text), rank: (await RankCommand.rankPage('prestigio', 0, ctx(me).message.author.id, 'telegram'))!.content };
    };
    const on = await view();
    expect(on.profile).toContain('<strong>Prestígio</strong> - <em>888.888.888</em>');
    expect(on.rank).toContain('**Ranking de Prestígio**');
    expect(on.rank).toContain('Você está em **#1**');
    expect(on.rank).toContain('com 888.888.888 de prestígio.');

    await SettingsDB.setPrestigeEnabled(false);
    try {
      const off = await view();
      expect(off.profile).toContain('<strong>Giros</strong>');
      expect(off.profile).not.toContain('Prestígio');
      expect(off.rank).toContain('ainda não abriu');
    } finally {
      await SettingsDB.setPrestigeEnabled(true);
    }
  });

  const onSite = (userId: number, promised = 2) => askCommandeer({ do: 'ascend', userId, promised });

  test("on the site, alone, it happens at once, and only for what was promised", async () => {
    const me = await player("Test site só", { coins: 150_000 });
    sentMessages.length = 0;
    expect(await onSite(me.id, 3)).toBe('no');
    expect(await ascendFromSite({ userId: me.id, promised: 2 }, Date.now() - 60_000)).toBe('no');
    expect(await coins(me)).toBe(150_000);
    expect((await Promise.all([onSite(me.id), onSite(me.id)])).sort()).toEqual(['done', 'no']);
    expect(await UsersDB.getUserById(me.id)).toMatchObject({ coins: 0, prestige: 2 });
    expect(sentMessages).toEqual([]);
  });

  test("on the site, the other account is asked in its chat and in its notifications, once", async () => {
    const { me, alt } = await pair();
    expect((await Promise.all([onSite(me.id), onSite(me.id)])).sort()).toEqual(['no', 'waiting']);
    await said(alt.platformId, 'quer ascender');
    const { id } = (await PrestigeDB.getWaiting(me.id))!;
    expect((await NotificationsDB.list(alt.id, 5)).map(n => n.notice)).toEqual([{ kind: 'ascendAsk', by: me.id, ascensionId: id }]);
    // answered in the bot, though it was asked on the site
    await press(alt, `a${id}`);
    await said(me.platformId, 'Você ascendeu e recebeu **2**');
    expect(sentMessages.filter(m => String(m.chatId) === alt.platformId && textOf(m).includes('quer ascender'))).toHaveLength(1);
    expect(await coins(me)).toBe(0);
  });

  test("closed until it is turned on", async () => {
    const me = await player("Test fechado", { coins: 40_000, prestige: 9 });
    const yes = await ask(me);
    await SettingsDB.setPrestigeEnabled(false);
    try {
      for (const run of [() => AscenderCommand.confirm(ctx(me)), () => PrestigioCommand.execute(ctx(me))]) {
        sentMessages.length = 0;
        await run();
        await said(me.platformId, 'ainda não abriu');
      }
      expect((await press(me, yes)).content).toContain('ainda não abriu');
      expect(await onSite(me.id, 1)).toBe('no');
      expect((await shop(me, 'b-drawLimit-0'))!.content).toContain('ainda não abriu');
      expect(await UsersDB.getUserById(me.id)).toMatchObject({ coins: 40_000, prestige: 9 });
    } finally {
      await SettingsDB.setPrestigeEnabled(true);
    }
  });
});
