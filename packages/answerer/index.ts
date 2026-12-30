import { Worker, DelayedError, MetricsTime, type Job, type RateLimiterOptions } from 'bullmq'
import { connection } from '@girae/common/queue'
import { RESPONSE_QUEUE_NAME, DISCORD_RESPONSE_QUEUE_NAME } from '@girae/common/queue/constants'
import type { PendingResponse } from '@girae/common/commands/types'
import { sendAnswer, type SendResult } from './handler'
import { pause, pausedUntil } from './pauses'
import { info, error } from '@girae/common/logger'
import { startHealthServer } from '@girae/common/health'
import { isPermanentSendError, extractRetryAfter, withoutMedia } from './error'

startHealthServer(parseInt(process.env.PORT ?? '8080', 10))

const jobLabel = (data: { method?: string; platform?: string; chatId?: string; messageId?: string } | undefined) =>
  data ? `${data.method}/${data.platform} chat=${data.chatId} msg=${data.messageId ?? '-'}` : 'unknown'

async function answer(job: Job<PendingResponse>, token?: string): Promise<SendResult | undefined> {
  const wait = pausedUntil(job.data.chatId)
  if (wait && token) {
    await job.moveToDelayed(wait, token)
    throw new DelayedError()
  }

  try {
    return await sendAnswer(job.data)
  } catch (err: any) {
    const retryAfter = extractRetryAfter(err)
    if (typeof retryAfter === 'number' && token) {
      info('answerer', `Response job ${job.id} (${jobLabel(job.data)}) rate-limited, retrying in ${retryAfter}s`)
      pause(job.data.chatId, retryAfter)
      await job.moveToDelayed(Date.now() + retryAfter * 1000, token)
      throw new DelayedError()
    }
    const isLastAttempt = isPermanentSendError(err) || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)
    const text = isLastAttempt ? withoutMedia(job.data, err) : undefined
    if (text) {
      info('answerer', `Response job ${job.id} (${jobLabel(job.data)}) could not send its image, sending only the text: ${err.message}`)
      // saved, so if the text has to wait it's still only the text
      await job.updateData(text)
      return answer(job, token)
    }
    if (isPermanentSendError(err)) {
      info('answerer', `Response job ${job.id} (${jobLabel(job.data)}) permanently unsendable, not retrying: ${err.message}`)
      return
    }
    throw err
  }
}

const startWorker = (queue: string, limiter?: RateLimiterOptions) => {
  const worker = new Worker<PendingResponse>(queue, async (job, token) => {
    const waitMs = Date.now() - job.timestamp
    if (waitMs > 5000) info('answerer', `Response job ${job.id} (${jobLabel(job.data)}) started after waiting ${waitMs}ms in queue`)
    return answer(job, token)
  }, {
    connection,
    // they spend their time waiting for an answer. with few, some slow videos hold up every reply
    concurrency: 20,
    limiter,
    metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 },
  })

  worker.on('completed', (job) => {
    info('answerer', `Response job ${job.id} (${jobLabel(job.data)}) completed`)
  })

  worker.on('failed', (job, err) => {
    error('answerer', `Response job ${job?.id} (${jobLabel(job?.data)}) failed after ${job?.attemptsMade ?? '?'} attempt(s): ${err.message}`)
  })

  return worker
}

// telegram allows about 30 messages per second per bot; past that it answers 429 and everything waits longer
export const worker = startWorker(RESPONSE_QUEUE_NAME, { max: 30, duration: 1000 })
// the library knows discord's limits
export const discordWorker = startWorker(DISCORD_RESPONSE_QUEUE_NAME)

info('answerer', 'Response workers are ready')

const shutdown = async () => {
  await Promise.all([worker.close(), discordWorker.close()])
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
