import { Command, QuickView, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply, deleteMsg } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { AuditDB } from '@girae/database/audit'
import { NotificationsDB } from '@girae/database/notifications'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { mention } from '@girae/common/utilities/mention'
import { STAFF_GROUP_CHAT_ID } from '../../services/guards'
import { buildCtx } from '../../services/syntheticCtx'
import { oneItem } from '../../services/users/dm'
import { cardCativeiro, cativeiroEligibilityGuard, submissionItem, uploadMedia, type Customizable } from '../../services/cards/cativeiro'
import type { cardCustomizationSubmissions } from '@girae/database/schemas/cards'
import { fill } from '@girae/i18n'
import { repliesFor } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

type Submission = typeof cardCustomizationSubmissions.$inferSelect

export const REVIEW_CHAT_ID = STAFF_GROUP_CHAT_ID
export const REVIEW_THREAD_ID = '18'

// Shared by cativeiroApprove/cativeiroReject: replaces the submission message with a decision message in the same topic.
async function postDecisionMessage(
  submission: Submission, item: Awaited<ReturnType<typeof submissionItem>>,
  verb: 'aprovou' | 'rejeitou', hashtagPrefix: 'APROVAÇÃO' | 'REJEIÇÃO', // staff
  reviewerName: string, clickerUserId: string, platform: Platform,
) {
  const isVideo = submission.mediaType === 'video'
  const emoji = isVideo ? '🎥' : '🖼️'
  const hashtag = `#${hashtagPrefix}_DE_${isVideo ? 'VÍDEO' : 'FOTO'}` // staff
  const mediaLabel = isVideo ? 'o vídeo customizado' : 'a imagem customizada' // staff
  const reviewerMention = mention(platform, clickerUserId, reviewerName)
  const submitterMention = mention(submission.submitterPlatform as 'telegram' | 'discord', submission.submitterPlatformId, submission.submitterName, 'telegram')

  const reviewCtx = buildCtx('telegram', clickerUserId, reviewerName, submission.reviewChatId ?? REVIEW_CHAT_ID, REVIEW_THREAD_ID)
  if (submission.reviewMessageId) await deleteMsg(reviewCtx, submission.reviewMessageId)

  await reply(reviewCtx, {
    content: `${emoji} ${hashtag}\n\n👮🏼 ${reviewerMention} ${verb} ${mediaLabel} de ${submitterMention} para ${item.kind.staffName} ${item.label}.`,
    photoUrl: submission.mediaUrl,
    isVideo,
  })
}

// the body of both buttons
async function review(
  approve: boolean, arg: string, clickerUserId: string, platform: Platform, chatId: string | undefined,
): Promise<string> {
  // the data of a button can be forged, the chat it was pressed in can't
  if (chatId !== REVIEW_CHAT_ID) return 'Só a equipe pode revisar.' // staff
  const submissionId = parseInt(arg, 10)
  const reviewer = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
  if (isNaN(submissionId) || !reviewer) return 'Erro ao processar.'

  const result = await (approve ? CardsDB.approveCativeiroSubmission(submissionId) : CardsDB.rejectCativeiroSubmission(submissionId))
  if (!result.ok) {
    return 'reason' in result && result.reason === 'not_eligible'
      ? '⚠️ O usuário não tem mais cópias suficientes - não é mais elegível para cativeiro.' // staff
      : '⚠️ Essa submissão já foi revisada.' // staff
  }

  const { submission } = result
  const item = await submissionItem(submission)
  await AuditDB.log(reviewer.id, approve ? 'cativeiro.approve' : 'cativeiro.reject', { submissionId, ...item.kind.target(item.id), userId: submission.userId })
  await postDecisionMessage(submission, item, approve ? 'aprovou' : 'rejeitou', approve ? 'APROVAÇÃO' : 'REJEIÇÃO', reviewer.displayName, clickerUserId, platform) // staff

  await NotificationsDB.add(submission.userId, { kind: approve ? 'uploadApproved' : 'uploadRejected', ...oneItem(item.kind.what, item.id) })
  const submitterPlatform = submission.submitterPlatform as Platform
  const texts = (await repliesFor(submitterPlatform, submission.submitterPlatformId)).t.cativeiro[item.kind.what]
  // exclusively the player's own private chat, never wherever /upload was run from.
  const dm = buildCtx(submitterPlatform, submission.submitterPlatformId, submission.submitterName, submission.submitterPlatformId)
  await reply(dm, {
    content: fill(approve ? texts.approved : texts.rejected, { item: item.label }),
    ...(approve && { photoUrl: submission.mediaUrl, isVideo: submission.mediaType === 'video' }),
  })
  return approve ? '✅ Aprovado!' : '❌ Rejeitado.'
}

export default class UploadCommand extends Command {
  static override info = {
    name: 'upload',
    ...commandText('upload'),
  }

  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD, guard: cativeiroEligibilityGuard(cardCativeiro), nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { card?: Customizable }) {
    await uploadMedia(ctx, cardCativeiro, args.card)
  }

  @QuickView({ name: 'cativeiroApprove' })
  static async cativeiroApprove(arg: string, clickerUserId: string, platform: Platform, chatId?: string): Promise<string> {
    return review(true, arg, clickerUserId, platform, chatId)
  }

  @QuickView({ name: 'cativeiroReject' })
  static async cativeiroReject(arg: string, clickerUserId: string, platform: Platform, chatId?: string): Promise<string> {
    return review(false, arg, clickerUserId, platform, chatId)
  }
}
