import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { sentMessages, TestFixtures } from "@girae/tests";
import { CardsDB } from "@girae/database/cards";
import { db } from "@girae/database/index";
import { cardCustomizationSubmissions } from "@girae/database/schemas/cards";
import { auditLogs } from "@girae/database/schemas/audit";
import { eq } from "drizzle-orm";
import UploadCommand from "../../commands/cards/upload";
import { STAFF_GROUP_CHAT_ID } from "../../services/guards";

describe("/upload's cativeiroApprove/cativeiroReject QuickViews", () => {
  const fx = new TestFixtures();
  let userId: number;
  let reviewerId: number;
  let reviewerPlatformId: string;
  let cardId: number;

  const submitter = { platform: 'none', platformId: 'test-review-submitter', name: 'Test Submitter', chatId: 'test-review-submitter' };

  beforeAll(async () => {
    await import("@girae/answerer/index");

    reviewerPlatformId = `test-reviewer-${Bun.randomUUIDv7()}`;
    const reviewer = await fx.user({ displayName: "Test Reviewer", platform: 'telegram', platformId: reviewerPlatformId });
    reviewerId = reviewer.id;
    const owner = await fx.user({ displayName: "Test Review Owner", platform: 'none', platformId: submitter.platformId });
    userId = owner.id;
    const rarityId = (await fx.rarity({ name: "Test Review Rarity", cativeiroThreshold: 5 })).id;
    cardId = (await fx.card({ name: "Test Review Card", rarityId })).id;
    await fx.ownCard(userId, cardId, 5);

    fx.onCleanup(async () => { await db.delete(cardCustomizationSubmissions).where(eq(cardCustomizationSubmissions.userId, userId)); });
    // approve/reject write AuditDB.log(reviewer.id, ...) rows - must clear those before the
    // reviewer fixture's own cleanup deletes the user, or the FK on audit_logs blocks it.
    fx.onCleanup(async () => { await db.delete(auditLogs).where(eq(auditLogs.actorUserId, reviewerId)); });
  });

  afterAll(() => fx.cleanup());

  test("a click from any chat but the staff group decides nothing", async () => {
    const { submission } = await CardsDB.createCativeiroSubmission(userId, { cardId }, 'https://example.com/forged.jpg', 'photo', submitter);
    for (const chatId of [reviewerPlatformId, undefined]) {
      await UploadCommand.cativeiroApprove(String(submission!.id), reviewerPlatformId, 'telegram', chatId);
      await UploadCommand.cativeiroReject(String(submission!.id), reviewerPlatformId, 'telegram', chatId);
    }
    const [after] = await db.select().from(cardCustomizationSubmissions).where(eq(cardCustomizationSubmissions.id, submission!.id));
    expect(after!.status).toBe('pending');
    await db.delete(cardCustomizationSubmissions).where(eq(cardCustomizationSubmissions.id, submission!.id));
  });

  test("approve writes the customization onto userCards and is a no-op on a second click", async () => {
    const submitResult = await CardsDB.createCativeiroSubmission(userId, { cardId }, 'https://example.com/approved.jpg', 'photo', submitter);
    const submissionId = submitResult.submission!.id;

    const firstClick = await UploadCommand.cativeiroApprove(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(firstClick).toBe('✅ Aprovado!');

    const owned = await CardsDB.getUserCard(userId, cardId);
    expect(owned?.customMediaUrl).toBe('https://example.com/approved.jpg');

    const decisionMessage = sentMessages.find((m: any) => m.caption?.includes('APROVAÇÃO_DE_FOTO'));
    expect(decisionMessage?.caption).toContain('🖼️ #APROVAÇÃO_DE_FOTO');

    const secondClick = await UploadCommand.cativeiroApprove(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(secondClick).toContain('já foi revisada');
  });

  test("approving a video submission uses the 🎥 emoji, not the photo one", async () => {
    const submitResult = await CardsDB.createCativeiroSubmission(userId, { cardId }, 'https://example.com/approved.mp4', 'video', submitter);
    const submissionId = submitResult.submission!.id;

    const click = await UploadCommand.cativeiroApprove(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(click).toBe('✅ Aprovado!');

    const decisionMessage = sentMessages.find((m: any) => m.caption?.includes('APROVAÇÃO_DE_VÍDEO'));
    expect(decisionMessage?.caption).toContain('🎥 #APROVAÇÃO_DE_VÍDEO');
  });

  test("reject doesn't touch userCards and is a no-op on a second click", async () => {
    const before = await CardsDB.getUserCard(userId, cardId);
    const submitResult = await CardsDB.createCativeiroSubmission(userId, { cardId }, 'https://example.com/rejected.jpg', 'photo', submitter);
    const submissionId = submitResult.submission!.id;

    const firstClick = await UploadCommand.cativeiroReject(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(firstClick).toBe('❌ Rejeitado.');

    const after = await CardsDB.getUserCard(userId, cardId);
    expect(after?.customMediaUrl).toBe(before?.customMediaUrl);

    const secondClick = await UploadCommand.cativeiroReject(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(secondClick).toContain('já foi revisada');
  });

  test("an unknown submission id is handled gracefully", async () => {
    const result = await UploadCommand.cativeiroApprove('999999999', reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
    expect(result).toContain('já foi revisada');
  });

  test("approving a submission after the user dropped below threshold is refused, not silently applied", async () => {
    const { userCards } = await import("@girae/database/schemas/cards");
    const { and } = await import("drizzle-orm");
    const submitResult = await CardsDB.createCativeiroSubmission(userId, { cardId }, 'https://example.com/stale.jpg', 'photo', submitter);
    const submissionId = submitResult.submission!.id;

    await db.update(userCards).set({ count: 1 }).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)));

    try {
      const before = await CardsDB.getUserCard(userId, cardId);
      const click = await UploadCommand.cativeiroApprove(String(submissionId), reviewerPlatformId, 'telegram', STAFF_GROUP_CHAT_ID);
      expect(click).toContain('não é mais elegível');

      const after = await CardsDB.getUserCard(userId, cardId);
      expect(after?.customMediaUrl).toBe(before?.customMediaUrl);
    } finally {
      await db.update(userCards).set({ count: 5 }).where(and(eq(userCards.userId, userId), eq(userCards.cardId, cardId)));
      await CardsDB.rejectCativeiroSubmission(submissionId);
    }
  });
});
