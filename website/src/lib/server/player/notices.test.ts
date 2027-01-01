import { afterAll, beforeAll, expect, test } from "bun:test";
import { TestFixtures } from "../../../../../packages/tests";
import { BlocksDB } from "@girae/database/blocks";
import { db } from "@girae/database/index";
import { type Notice, NotificationsDB } from "@girae/database/notifications";
import { notifications } from "@girae/database/schemas/notifications";
import { PrestigeDB } from "@girae/database/prestige";
import { SettingsDB } from "@girae/database/settings";
import { UsersDB } from "@girae/database/users";
import texts from "@girae/i18n/pt/site/notices";
import { NOTICES_PER_PAGE, noticesPage } from "./notices";

const fx = new TestFixtures();
let me: NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>, other: typeof me;
let cardId: number, subcategoryId: number, prestige: boolean;
const at = (query = "") => new URL(`https://girae.io/beta/notificacoes${query}`);
const tell = (...notices: Notice[]) => db.insert(notifications).values(notices.map(({ kind, ...data }) => ({ userId: me.id, kind, data })));
// the newest one, in one of the languages
const newest = async (locale: "pt" | "en" = "pt") => (await noticesPage(me, at(), locale)).rows[0]!;
const GONE = 2_000_000_000;

beforeAll(async () => {
	prestige = await SettingsDB.isPrestigeEnabled();
	await SettingsDB.setPrestigeEnabled(true);
	me = (await UsersDB.getUserById((await fx.user({ displayName: "Test Notices" })).id))!;
	other = (await UsersDB.getUserById((await fx.user({ displayName: "$& {id} Test" })).id))!;
	const { id: categoryId } = await fx.category({ name: "Test Notices" });
	subcategoryId = (await fx.subcategory({ categoryId, name: "Test Notices Collection" })).id;
	cardId = (await fx.card({ name: "Test Notices Card", subcategoryId })).id;
});
afterAll(async () => {
	await SettingsDB.setPrestigeEnabled(prestige);
	await fx.cleanup();
});

test("a notice gets names, numbers and links in the reader's language", async () => {
	await tell({ kind: "outbid", auctionId: GONE, cardId, amount: 1200, current: 1500 });
	expect(await newest()).toMatchObject({
		isNew: true, ago: "agora", title: "Deram um lance maior no leilão de Test Notices Card",
		body: ["Você deu 1.200, agora está em 1.500. Suas moedas voltaram para você."], href: `/beta/card/${cardId}`, picture: { id: cardId },
	});
	expect(await newest("en")).toMatchObject({ title: "Someone outbid you on Test Notices Card", href: `/en/beta/card/${cardId}` });
	// the auction isn't running
	expect((await newest()).link).toBeUndefined();

	// a name is written as it is
	await tell({ kind: "donation", by: other.id, count: 3, cardId });
	expect((await newest()).title).toBe("$& {id} Test doou Test Notices Card e mais 2 para você");
	await tell({ kind: "collection", subcategoryId, coins: 500 });
	expect(await newest()).toMatchObject({ title: "Você completou Test Notices Collection", href: `/beta/cards/${subcategoryId}` });
});

test("every kind can be shown after what it's about was deleted", async () => {
	const gone = { by: GONE, cardId: GONE, entryId: undefined, auctionId: GONE, offerId: GONE, ascensionId: GONE, subcategoryId: GONE, amount: 5, fee: 1, current: 6, count: 2, coins: 7, prestige: 1, workflowId: "x", until: Date.now() + 60_000 };
	const kinds = Object.keys(texts.kinds);
	for (let i = 0; i < kinds.length; i += NOTICES_PER_PAGE) {
		const some = kinds.slice(i, i + NOTICES_PER_PAGE);
		await tell(...some.map((kind) => ({ kind, ...gone }) as unknown as Notice));
		for (const locale of ["pt", "en"] as const) {
			const { rows } = await noticesPage(me, at(), locale);
			for (const row of rows.slice(0, some.length)) {
				expect([row.title, ...row.body].join(" ")).not.toMatch(/\{\w+\}|undefined|NaN/);
				expect(row.title).toMatch(/^\p{Lu}/u);
				expect(row.picture).toBeUndefined();
			}
		}
	}
});

test("a question has buttons only while it can be answered", async () => {
	const ask = { kind: "connectAsk", by: other.id, workflowId: "x", until: Date.now() + 60_000 } as const;
	await tell(ask);
	expect((await newest()).ask).toEqual({});
	expect((await newest()).body).toHaveLength(2);
	await NotificationsDB.closeQuestion((await newest()).id);
	expect(await newest()).toMatchObject({ body: [texts.closed] });
	expect((await newest()).ask).toBeUndefined();
	await tell({ ...ask, until: Date.now() - 1 });
	expect((await newest()).ask).toBeUndefined();
	// someone else's ascension
	await tell({ kind: "ascendAsk", by: other.id, ascensionId: GONE });
	expect((await newest()).ask).toBeUndefined();
	expect(await PrestigeDB.getUnanswered(me.id, [GONE])).toEqual([]);
});

test("older ones are on the next page, and a made up address is the first", async () => {
	const first = await noticesPage(me, at(), "pt");
	expect(first).toMatchObject({ isFirst: true, older: first.rows.at(-1)!.id });
	const second = await noticesPage(me, at(`?antes=${first.older}`), "pt");
	expect(second.isFirst).toBe(false);
	expect(second.rows[0]!.id).toBeLessThan(first.older!);
	for (const bad of ["x", "-1", "0", "1.5", "99999999999", ""]) expect((await noticesPage(me, at(`?antes=${bad}`), "pt")).isFirst).toBe(true);
	const { rows } = await noticesPage(other, at(), "pt");
	expect(rows).toEqual([]);
});

test("whoever was reported can be blocked from the answer, until they are", async () => {
	await tell({ kind: "reportDismissed", by: other.id });
	expect(await newest()).toMatchObject({ block: other.id, from: { name: "$& {id} Test" }, title: "Respondemos à sua denúncia sobre $& {id} Test", body: ["Não encontramos nada contra as regras."] });
	await BlocksDB.block(me.id, other.id);
	expect((await newest()).block).toBeUndefined();
	await BlocksDB.unblock(me.id, other.id);
});
