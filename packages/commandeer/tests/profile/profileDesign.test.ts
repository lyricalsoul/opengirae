import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { designId, fakeCtx, lastReply, sentMessages, TestFixtures } from "@girae/tests";
import { eq } from "drizzle-orm";
import { db } from "@girae/database/index";
import { userProfiles } from "@girae/database/schemas/users";
import { boughtItems } from "@girae/database/schemas/vanities";
import ComprarCommand from "../../commands/vanity/comprar";
import ProfileCommand from "../../commands/users/profile";
import { bootstrapCommandeerWorkers } from "@girae/tests";

describe("/profile design", () => {
  const fx = new TestFixtures();
  const platformId = String(910_000_000_000 + Math.floor(Math.random() * 1e9));
  let userId: number, ficha: number, frase: number;

  beforeAll(async () => {
    await bootstrapCommandeerWorkers();
    userId = (await fx.user({ displayName: "Test Design", platform: 'telegram', platformId })).id;
    [ficha, frase] = [await designId('ficha_profile'), await designId('frase_profile')];
  });
  afterAll(() => fx.cleanup());
  beforeEach(() => { sentMessages.length = 0; });

  const show = async () => {
    await ProfileCommand.design(fakeCtx({ name: 'profile', authorId: platformId, platform: 'telegram', workflowID: Bun.randomUUIDv7() }));
    return JSON.stringify(await lastReply(sentMessages));
  };
  const tap = (arg: string, who = platformId) => ComprarCommand.equip(arg, who, 'telegram');
  const worn = async () => (await db.select().from(userProfiles).where(eq(userProfiles.userId, userId)))[0]!.equipedProfileId;

  test("only the standard one without any bought", async () => {
    const reply = await show();
    expect(reply).toContain('✅ Padrão');
    expect(reply).not.toContain('Ficha');
    expect(reply).toContain('/loja');
  });

  test("wears one, and goes back to the standard one", async () => {
    await db.insert(boughtItems).values([ficha, frase].map(itemId => ({ userId, itemId })));
    expect(await tap(`profile:${ficha}`)).toContain('Ficha');
    expect(await worn()).toBe(ficha);
    const reply = await show();
    for (const text of ['✅ Ficha', 'Frase', 'Padrão']) expect(reply).toContain(text);
    expect(reply).not.toContain('✅ Padrão');

    expect(await tap('profile:0')).toContain('voltou para o visual padrão');
    expect(await worn()).toBeNull();
  });

  test("the button acts on whoever taps it, and not on what they don't own", async () => {
    await tap(`profile:${ficha}`);
    const other = await fx.user({ displayName: "Test Other", platform: 'telegram', platformId: `${platformId}1` });
    await tap('profile:0', `${platformId}1`);
    expect(await worn()).toBe(ficha);
    expect(await tap(`profile:${ficha}`, `${platformId}1`)).toBe('Você não tem este item.');
    expect(await tap('profile:99999999999999')).toBe('Você não tem este item.');
    expect(await tap('profile:x')).toBe('Não foi possível equipar.');
    expect(other.id).not.toBe(userId);
  });
});
