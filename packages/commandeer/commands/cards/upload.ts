import { Command, QuickView, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply, deleteMsg } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { AuditDB } from '@girae/database/audit'
import { uploadQueue } from '@girae/common/queue'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { buildCtx } from '../../services/syntheticCtx'
import { cativeiroEligibilityGuard, MAX_UPLOAD_BYTES, isVideoLike } from '../../services/cards/cativeiro'
import type { cardCustomizationSubmissions } from '@girae/database/schemas/cards'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

type CardDetails = NonNullable<Awaited<ReturnType<typeof CardsDB.getCardWithDetails>>>
type Submission = typeof cardCustomizationSubmissions.$inferSelect

export const REVIEW_CHAT_ID = '-1004377125716'
export const REVIEW_THREAD_ID = '18'

// matches RESPONSE_JOB_OPTIONS' retry convention (packages/common/dbos/messaging.ts) - a transient
// CDN/S3 blip shouldn't silently drop a submission.
const UPLOAD_JOB_OPTIONS = { attempts: 3, backoff: { type: 'exponential', delay: 1000 } } as const

// Shared by cativeiroApprove/cativeiroReject: replaces the submission message with a decision message in the same topic.
async function postDecisionMessage(
  submission: Submission, card: CardDetails | undefined,
  verb: 'aprovou' | 'rejeitou', hashtagPrefix: 'APROVAÇÃO' | 'REJEIÇÃO', // staff
  reviewerName: string, clickerUserId: string, platform: Platform,
) {
  const isVideo = submission.mediaType === 'video'
  const emoji = isVideo ? '🎥' : '🖼️'
  const hashtag = `#${hashtagPrefix}_DE_${isVideo ? 'VÍDEO' : 'FOTO'}` // staff
  const mediaLabel = isVideo ? 'o vídeo customizado' : 'a imagem customizada' // staff
  const reviewerMention = mention(platform, clickerUserId, reviewerName)
  const submitterMention = mention(submission.submitterPlatform as 'telegram' | 'discord', submission.submitterPlatformId, submission.submitterName)

  const reviewCtx = buildCtx('telegram', clickerUserId, reviewerName, submission.reviewChatId ?? REVIEW_CHAT_ID, REVIEW_THREAD_ID)
  if (submission.reviewMessageId) await deleteMsg(reviewCtx, submission.reviewMessageId)

  await reply(reviewCtx, {
    content: `${emoji} ${hashtag}\n\n👮🏼 ${reviewerMention} ${verb} ${mediaLabel} de ${submitterMention} para o card ${card?.rarityEmoji ?? ''} \`${submission.cardId}\`. **${escapeMarkdown(card?.name ?? '?')}**.`,
    photoUrl: submission.mediaUrl,
    isVideo,
  })
}

export default class UploadCommand extends Command {
  static override info = {
    name: 'upload',
    ...commandText('upload'),
  }

  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD, guard: cativeiroEligibilityGuard, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { card?: CardDetails }) {
    const { t } = repliesIn(ctx.locale)
    if (!args.card) {
      await reply(ctx, t.cativeiro.howToUpload)
      return
    }

    const source = ctx.message.photoUrl ? ctx.message : ctx.message.replyTo

    // TODO: once the new file system is in place, MAX_UPLOAD should go to 50MB and the string above needs to change
    if ((source?.fileSizeBytes ?? 0) > MAX_UPLOAD_BYTES) {
      await reply(ctx, t.cativeiro.tooBig)
      return
    }

    const photoUrl = source?.photoUrl
    if (!photoUrl) {
      await reply(ctx, t.cativeiro.noMedia)
      return
    }

    const isVideo = isVideoLike(source)

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    await uploadQueue.add('processUpload', {
      userId: user.id,
      cardId: args.card.id,
      photoUrl,
      isVideo,
      ctx: {
        platform: ctx.message.platform,
        authorId: ctx.message.author.id,
        authorName: ctx.message.author.name,
        chatId: ctx.message.chat.id,
        threadId: ctx.message.chat.threadId,
      },
    }, UPLOAD_JOB_OPTIONS)

    await reply(ctx, fill(t.cativeiro.received, { card: `${args.card.rarityEmoji} \`${args.card.id}\`. **${escapeMarkdown(args.card.name)}**` }))
  }

  @QuickView({ name: 'cativeiroApprove' })
  static async cativeiroApprove(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const submissionId = parseInt(arg, 10)
    if (isNaN(submissionId)) return 'Erro ao processar.'

    const reviewer = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!reviewer) return 'Erro ao processar.'

    const result = await CardsDB.approveCativeiroSubmission(submissionId)
    if (!result.ok) {
      return result.reason === 'not_eligible'
        ? '⚠️ O usuário não tem mais cópias suficientes desse card - não é mais elegível para cativeiro.' // staff
        : '⚠️ Essa submissão já foi revisada.' // staff
    }

    const { submission } = result
    await AuditDB.log(reviewer.id, 'cativeiro.approve', { submissionId, cardId: submission.cardId, userId: submission.userId })

    const card = await CardsDB.getCardWithDetails(submission.cardId)
    await postDecisionMessage(submission, card, 'aprovou', 'APROVAÇÃO', reviewer.displayName, clickerUserId, platform) // staff

    const { t } = await repliesFor(submission.submitterPlatform as Platform, submission.submitterPlatformId)
    // exclusively the player's own private chat, never wherever /upload was run from.
    const dm = buildCtx(submission.submitterPlatform as 'telegram' | 'discord', submission.submitterPlatformId, submission.submitterName, submission.submitterPlatformId)
    await reply(dm, {
      content: fill(t.cativeiro.approved, { card: `${card?.rarityEmoji ?? ''} \`${submission.cardId}\`. **${escapeMarkdown(card?.name ?? '?')}**` }),
      photoUrl: submission.mediaUrl,
      isVideo: submission.mediaType === 'video',
    })

    return '✅ Aprovado!'
  }

  @QuickView({ name: 'cativeiroReject' })
  static async cativeiroReject(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const submissionId = parseInt(arg, 10)
    if (isNaN(submissionId)) return 'Erro ao processar.'

    const reviewer = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!reviewer) return 'Erro ao processar.'

    const result = await CardsDB.rejectCativeiroSubmission(submissionId)
    if (!result.ok) return '⚠️ Essa submissão já foi revisada.' // staff

    const { submission } = result
    await AuditDB.log(reviewer.id, 'cativeiro.reject', { submissionId, cardId: submission.cardId, userId: submission.userId })

    const card = await CardsDB.getCardWithDetails(submission.cardId)
    await postDecisionMessage(submission, card, 'rejeitou', 'REJEIÇÃO', reviewer.displayName, clickerUserId, platform) // staff

    const { t } = await repliesFor(submission.submitterPlatform as Platform, submission.submitterPlatformId)
    const dm = buildCtx(submission.submitterPlatform as 'telegram' | 'discord', submission.submitterPlatformId, submission.submitterName, submission.submitterPlatformId)
    await reply(dm, fill(t.cativeiro.rejected, { card: `${card?.rarityEmoji ?? ''} \`${submission.cardId}\`. **${escapeMarkdown(card?.name ?? '?')}**` }))

    return '❌ Rejeitado.'
  }
}
