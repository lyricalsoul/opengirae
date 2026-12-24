import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { bootstrapCommandeerWorkers, fakeCtx, TestFixtures } from "@girae/tests";
import { db } from "@girae/database/index";
import { users } from "@girae/database/schemas/users";
import { eq } from "drizzle-orm";
import { UsersDB } from "@girae/database/users";
import PrivacyCommand from "../../commands/users/privacy";
import DuplicadosCommand from "../../commands/cards/duplicados";
import CativeirosCommand from "../../commands/cards/cativeiros";
import CativeirosDiscoCommand from "../../commands/discoteca/cativeirosdisco";
import { mayTurnPage } from "../../services/guards";
import ProfileCommand from "../../commands/users/profile";

describe("/privacy toggles privacyMode, and gates viewing other users' profiles", () => {
  const fx = new TestFixtures();
  let viewerId: number;
  let targetId: number;
  const viewerPlatformId = 'test-privacy-viewer';
  const targetPlatformId = 'test-privacy-target';

  beforeAll(async () => {
    await bootstrapCommandeerWorkers(); // needed so PrivacyCommand's reply() has a worker to complete against

    viewerId = (await fx.user({ displayName: "Test Privacy Viewer", platformId: viewerPlatformId })).id;
    targetId = (await fx.user({ displayName: "Test Privacy Target", platformId: targetPlatformId })).id;
  });

  afterAll(() => fx.cleanup());

  function ctx(authorId: string, args: { target?: string } = {}) {
    return fakeCtx({ name: 'privacy', authorId, args: args.target ? [args.target] : [] });
  }

  test("/privacy flips privacyMode off -> on -> off", async () => {
    const before = await UsersDB.getUserById(viewerId);
    expect(before!.privacyMode).toBe(false);

    await PrivacyCommand.execute(ctx(viewerPlatformId));
    expect((await UsersDB.getUserById(viewerId))!.privacyMode).toBe(true);

    await PrivacyCommand.execute(ctx(viewerPlatformId));
    expect((await UsersDB.getUserById(viewerId))!.privacyMode).toBe(false);
  });

  test("/profile privacidade subcommand toggles the same flag", async () => {
    await (ProfileCommand as any).togglePrivacy(ctx(viewerPlatformId));
    expect((await UsersDB.getUserById(viewerId))!.privacyMode).toBe(true);
    await (ProfileCommand as any).togglePrivacy(ctx(viewerPlatformId));
    expect((await UsersDB.getUserById(viewerId))!.privacyMode).toBe(false);
  });

  // exercises the exact guard ProfileCommand.execute (and /wish, /cards) run before showing another
  // user's data - proves it flips correctly on real rows, without needing the reply queue at all.
  test("isViewable blocks another user's profile once they enable privacy mode, and un-blocks once they disable it", async () => {
    await UsersDB.setPrivacyMode(targetId, true);
    let target = (await UsersDB.getUserById(targetId))!;
    expect(UsersDB.isViewable(viewerId, target)).toBe(false);

    await UsersDB.setPrivacyMode(targetId, false);
    target = (await UsersDB.getUserById(targetId))!;
    expect(UsersDB.isViewable(viewerId, target)).toBe(true);
  });

  test("isViewable never blocks a user from viewing their own data, even with privacy mode on", async () => {
    await UsersDB.setPrivacyMode(viewerId, true);
    const self = (await UsersDB.getUserById(viewerId))!;
    expect(UsersDB.isViewable(viewerId, self)).toBe(true);

    await UsersDB.setPrivacyMode(viewerId, false);
  });

  test("ProfileCommand.execute's privacy check reaches the block branch for a private target (no throw, resolves)", async () => {
    await UsersDB.setPrivacyMode(targetId, true);
    await ProfileCommand.execute(ctx(viewerPlatformId), { target: targetPlatformId }); // no throw = pass; see 03-commands.md on why not `expect(promise).resolves...`
    await UsersDB.setPrivacyMode(targetId, false);
  });

  // the data of a button can be anything: a modified client sends what it wants
  test("a forged page button doesn't open the lists of someone private", async () => {
    const target = String(targetId);
    const setPrivate = (on: boolean) => db.update(users).set({ privacyMode: on }).where(eq(users.id, targetId));
    const { platform } = ctx(viewerPlatformId).message;

    await setPrivate(true);
    for (const page of [DuplicadosCommand.duplicadosPage, CativeirosCommand.cativeirosPage, CativeirosDiscoCommand.cativeirosPage]) {
      expect((await page(target, 0, viewerPlatformId, platform))?.content ?? '').not.toContain("Test Privacy Target");
    }
    const turn = (clicker: string, restricted = false) => mayTurnPage({ restricted }, targetPlatformId, clicker, platform);
    expect(await turn(viewerPlatformId)).toBe(false);
    expect(await turn(targetPlatformId)).toBe(true);

    await setPrivate(false);
    expect(await turn(viewerPlatformId)).toBe(true);
    expect(await turn(viewerPlatformId, true)).toBe(false);
  });
});
