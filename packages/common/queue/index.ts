import { createNodeRedisClient, Queue } from 'bullmq'
import { COMMAND_QUEUE_NAME, RESPONSE_QUEUE_NAME, DISCORD_RESPONSE_QUEUE_NAME, RESUME_QUEUE_NAME, QUICKVIEW_QUEUE_NAME, PAGE_QUEUE_NAME, UPLOAD_QUEUE_NAME, DEFAULT_JOB_RETENTION } from './constants'
import { rawClient, ensureRedisConnected } from '../redis'
import type { Platform } from '../commands/types'

export { rawClient }
await ensureRedisConnected()

export const connection = createNodeRedisClient(rawClient)

export const commandQueue = new Queue(COMMAND_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
export const responseQueue = new Queue(RESPONSE_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
// apart, so one platform being slow or down doesn't hold up the other
export const discordResponseQueue = new Queue(DISCORD_RESPONSE_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
export const responseQueueOf = (platform: Platform) => platform === 'discord' ? discordResponseQueue : responseQueue
export const resumeQueue = new Queue(RESUME_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
export const quickViewQueue = new Queue(QUICKVIEW_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
export const pageQueue = new Queue(PAGE_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })
export const uploadQueue = new Queue(UPLOAD_QUEUE_NAME, { connection, defaultJobOptions: DEFAULT_JOB_RETENTION })

// a queue keeps the error of a setup that failed and repeats it forever, and loading the commands blocks for long enough to make it time out
await Promise.all([commandQueue, responseQueue, discordResponseQueue, resumeQueue, quickViewQueue, pageQueue, uploadQueue].map(q => q.waitUntilReady()))
