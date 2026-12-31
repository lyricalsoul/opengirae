import { submissionItem } from './services/cards/cativeiro'
import { Worker, MetricsTime, type Job } from 'bullmq'
import { connection, responseQueueOf } from '@girae/common/queue'
import { answerSite } from './services/gacha/siteDraw'
import { giftFromSite, thankFromSite } from './services/donations/siteGift'
import { ascendFromSite } from './services/prestige/ascension'
import { answerConnect } from './services/users/connectAnswer'
import type { SiteAsk } from '@girae/common/queue/site'
import { COMMAND_QUEUE_NAME, SITE_QUEUE_NAME, RESUME_QUEUE_NAME, QUICKVIEW_QUEUE_NAME, PAGE_QUEUE_NAME, UPLOAD_QUEUE_NAME } from '@girae/common/queue/constants'
import { executeCommand } from './services/commands'
import { DBOS } from '@girae/common/dbos'
import { info, error } from '@girae/common/logger'
import { findQuickView, findPage } from './loaders/commands'
import type { PendingResponse, Platform } from '@girae/common/commands/types'
import { listenForReplies, pageNavSteps, reply, responseJobOptions } from '@girae/common/dbos/messaging'
import { repliesFor } from '@girae/common/replies'
import { CardsDB } from '@girae/database/cards'
import { uploadFromUrl } from '@girae/common/utilities/storage'
import { buildCtx } from './services/syntheticCtx'
import { mayTurnPage } from './services/guards'
import { mention } from '@girae/common/utilities/mention'
import { REVIEW_CHAT_ID, REVIEW_THREAD_ID } from './commands/cards/upload'

const QUEUE_WAIT_WARN_MS = 5000

listenForReplies()

export const commandWorker = new Worker(COMMAND_QUEUE_NAME, async (job) => {
  const waitMs = Date.now() - job.timestamp
  if (waitMs > QUEUE_WAIT_WARN_MS) info('commandeer', `Job ${job.id} (${job.data.name}) started after waiting ${waitMs}ms in queue`)
  await executeCommand(job.data)
}, { connection, concurrency: 10, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

commandWorker.on('completed', (job) => {
  info('commandeer', `Job ${job.id} (${job.data.name}) completed`)
})

commandWorker.on('failed', (job, err) => {
  error('commandeer', `Job ${job?.id} (${job?.data?.name}) failed: ${err.message}`)
})

export const resumeWorker = new Worker(RESUME_QUEUE_NAME, async (job) => {
  const { workflowID, eventName, value, messageId, clickerUserId } = job.data
  await DBOS.send(workflowID, { value, messageId, clickerUserId }, eventName)
}, { connection, concurrency: 10, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

resumeWorker.on('failed', (job, err) => {
  error('commandeer', `Resume job ${job?.id} (workflow: ${job?.data?.workflowID}) failed: ${err.message}`)
})

export const quickViewWorker = new Worker(QUICKVIEW_QUEUE_NAME, async (job) => {
  const waitMs = Date.now() - job.timestamp
  if (waitMs > QUEUE_WAIT_WARN_MS) info('commandeer', `Quick view job ${job.id} (${job.data.handler}) started after waiting ${waitMs}ms in queue`)

  const { handler, arg, callbackQueryId, clickerUserId, chatId, platform } = job.data
  const entry = findQuickView(handler)
  const text: string = !entry ? (await repliesFor(platform, clickerUserId)).t.common.actionExpired : await (entry.module as any)[entry.methodName](arg, clickerUserId, platform, chatId) ?? ''

  await responseQueueOf(platform).add('answerCallbackQuery', {
    method: 'answerCallbackQuery',
    callbackQueryId,
    content: text,
    chatId: '',
    platform,
  } satisfies PendingResponse)
}, { connection, concurrency: 10, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

quickViewWorker.on('completed', (job) => {
  info('commandeer', `Quick view job ${job.id} (${job.data.handler}) completed`)
})

quickViewWorker.on('failed', (job, err) => {
  error('commandeer', `Quick view job ${job?.id} (handler: ${job?.data?.handler}) failed: ${err.message}`)
})

const ackPageCallback = (platform: PendingResponse['platform'], callbackQueryId: string | undefined, content: string) =>
  callbackQueryId
    ? responseQueueOf(platform).add('answerCallbackQuery', {
      method: 'answerCallbackQuery',
      callbackQueryId,
      content,
      chatId: '',
      platform,
    } satisfies PendingResponse)
    : undefined

export const pageWorker = new Worker(PAGE_QUEUE_NAME, async (job) => {
  const waitMs = Date.now() - job.timestamp
  if (waitMs > QUEUE_WAIT_WARN_MS) info('commandeer', `Page job ${job.id} (${job.data.handler}) started after waiting ${waitMs}ms in queue`)

  const { handler, page, authorId, arg, clickerUserId, chatId, messageId, callbackQueryId, platform } = job.data
  const entry = findPage(handler)
  if (!entry) {
    await ackPageCallback(platform, callbackQueryId, (await repliesFor(platform, clickerUserId)).t.common.actionExpired)
    return
  }
  if (!(await mayTurnPage(entry, authorId, clickerUserId, platform))) {
    await ackPageCallback(platform, callbackQueryId, (await repliesFor(platform, clickerUserId)).t.common.notYourAction)
    return
  }

  // discord gives up on a click after 3 seconds, and only lets an ephemeral message be edited through one it knows about
  const answersFirst = platform === 'discord'
  if (answersFirst) await ackPageCallback(platform, callbackQueryId, '')

  const result: {
    content: string
    photoUrl?: string
    isVideo?: boolean
    hasNext: boolean
    totalPages?: number
    extraRows?: Array<Array<{ text: string; arg: string; page: number }>>
  } | null = await (entry.module as any)[entry.methodName](arg, page, authorId, platform, chatId)
  if (!result) {
    if (!answersFirst) await ackPageCallback(platform, callbackQueryId, '')
    return
  }

  const pageButton = (label: string, targetPage: number, targetArg: string = arg) => ({
    text: label,
    callbackData: `pg:${handler}:${targetPage}:${authorId}:${targetArg}`,
  })
  const navRow = pageNavSteps(page, result.hasNext, result.totalPages).map(s => pageButton(s.text, s.page))
  const extraRows = (result.extraRows ?? []).map(row => row.map(b => pageButton(b.text, b.page, b.arg)))
  const buttons = [...extraRows, ...(navRow.length ? [navRow] : [])]

  const method = result.photoUrl ? 'editMessageMedia' : 'editMessageText'
  await Promise.all([
    responseQueueOf(platform).add('page', {
      method,
      chatId,
      messageId,
      content: result.content,
      photoUrl: result.photoUrl,
      isVideo: result.isVideo,
      platform,
      callbackQueryId: answersFirst ? callbackQueryId : undefined,
      buttons: buttons.length ? buttons : undefined,
    } satisfies PendingResponse, responseJobOptions(method)),
    answersFirst ? undefined : ackPageCallback(platform, callbackQueryId, ''),
  ])
}, { connection, concurrency: 10, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

pageWorker.on('completed', (job) => {
  info('commandeer', `Page job ${job.id} (${job.data.handler}) completed`)
})

pageWorker.on('failed', (job, err) => {
  error('commandeer', `Page job ${job?.id} (handler: ${job?.data?.handler}) failed: ${err.message}`)
})

export const uploadWorker = new Worker(UPLOAD_QUEUE_NAME, async (job) => {
  const { userId, cardId, entryId, photoUrl, isVideo, ctx } = job.data as {
    userId: number; cardId?: number; entryId?: number; photoUrl: string; isVideo: boolean
    ctx: { platform: Platform; authorId: string; authorName: string; chatId: string; threadId?: string }
  }

  const item = await submissionItem({ cardId, entryId })
  const cdnUrl = await uploadFromUrl(photoUrl, 'cativeiro', isVideo)
  const mediaType = isVideo ? 'video' as const : 'photo' as const

  const result = await CardsDB.createCativeiroSubmission(userId, item.kind.target(item.id), cdnUrl, mediaType, {
    platform: ctx.platform,
    platformId: ctx.authorId,
    name: ctx.authorName,
    chatId: ctx.chatId,
    threadId: ctx.threadId,
  })
  if (!result.ok || !result.submission) return // a second concurrent /upload for the same card already has a pending submission - nothing to do

  const reviewCtx = buildCtx('telegram', ctx.authorId, ctx.authorName, REVIEW_CHAT_ID, REVIEW_THREAD_ID)
  const reviewMessageId = await reply(reviewCtx, {
    content: `📸 \`${userId}\`. ${mention(ctx.platform, ctx.authorId, ctx.authorName, 'telegram')} enviou ${isVideo ? 'um vídeo personalizado' : 'uma imagem personalizada'} para ${item.kind.staffName} ${item.label}!\n\nAprove clicando em ✅ Aprovar, ou rejeite usando ❌ Rejeitar.`,
    photoUrl: cdnUrl,
    isVideo,
    buttons: [
      { text: '✅ Aprovar', quickView: { handler: 'cativeiroApprove', arg: String(result.submission.id) }, color: 'success' },
      { text: '❌ Rejeitar', quickView: { handler: 'cativeiroReject', arg: String(result.submission.id) }, color: 'danger' },
    ],
  })
  if (reviewMessageId) await CardsDB.setCativeiroSubmissionReviewMessage(result.submission.id, REVIEW_CHAT_ID, reviewMessageId)
}, { connection, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

uploadWorker.on('failed', (job, err) => {
  error('commandeer', `Upload job ${job?.id} (card: ${job?.data?.cardId}, entry: ${job?.data?.entryId}) failed: ${err.message}`)
})

export const siteWorker = new Worker(SITE_QUEUE_NAME, async (job: Job<SiteAsk>) => {
  const { data, timestamp } = job
  if (data.do === 'answer') return answerConnect(data)
  if (data.do === 'gift') return giftFromSite(data, timestamp)
  if (data.do === 'thank') return thankFromSite(data, timestamp)
  return data.do === 'ascend' ? ascendFromSite(data, timestamp) : answerSite(data, timestamp)
}, { connection, concurrency: 10, metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 } })

siteWorker.on('failed', (job, err) => {
  error('commandeer', `Site job ${job?.id} (${job?.name}) failed: ${err.message}`)
})

const shutdown = async () => {
  await Promise.all([commandWorker.close(), resumeWorker.close(), quickViewWorker.close(), pageWorker.close(), uploadWorker.close(), siteWorker.close()])
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

