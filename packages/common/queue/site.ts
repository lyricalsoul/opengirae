import { createNodeRedisClient, Queue } from 'bullmq'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Gift } from '@girae/database/schemas/reports'
import { warn } from '../logger'
import { ensureRedisConnected, rawClient } from '../redis'
import { DEFAULT_JOB_RETENTION, SITE_QUEUE_NAME } from './constants'

// how the website asks commandeer to do something and waits for the answer. it doesn't import ./index: that one opens every queue, and the build of the site has no redis

export type SiteCollection = { id: number; name: string; emoji: string; categoryId: number; entryType?: 'album' | 'single' }
export type OpenDraw = { state: 'open'; drawId: string; categoryId: number; missed: boolean; until: number; options: SiteCollection[] }
export type SiteCard = { id: number; name: string; imageUrl: string | null; collection: string; entryType?: 'album' | 'single' }
type Extras = { completed: { name: string; coins: number }[]; wanted?: { name: string; reward: number } }
export type DrawnOne = { state: 'drawn'; card: SiteCard & { count: number; rarity: string; tags: string[]; threshold: number | null }; from: SiteCollection } & Extras
export type DrawnMany = { state: 'many'; used: number; cards: (SiteCard & { count: number; rarity: string; isNew: boolean })[] } & Extras
export type NoDraw = { state: 'over'; name: string } | { state: 'none' | 'spent' | 'expired' | 'empty' | 'failed' | 'unavailable' | 'noFavorites' | 'favoritesUnavailable' }

export type SiteAsk =
  | { do: 'current'; userId: number }
  | { do: 'start'; userId: number; categoryId: number }
  | { do: 'choose'; userId: number; drawId: string; collectionId: number }
  | { do: 'answer'; userId: number; noticeId: number; accept: boolean }
  | { do: 'ascend'; userId: number; promised: number }
  | { do: 'gift'; userId: number; toUserId: number; gift: Gift; text?: string }
  | { do: 'thank'; userId: number; noticeId: number }
  | { do: 'many'; userId: number; quantity: number; where: 'favorites' | 'any' | { categoryId: number } }
// what gacha/siteDraw answers
export type DrawAsk = Exclude<SiteAsk, { do: 'answer' | 'ascend' | 'gift' | 'thank' }>
export type SiteAnswer = OpenDraw | DrawnOne | DrawnMany | NoDraw
// what became of a /conectar answered on the site. gone: it isn't waiting anymore
export type ConnectAnswer = 'ok' | 'refused' | 'gone' | 'already' | 'elsewhere' | 'full'
// waiting: the other accounts were asked. no: it can't happen anymore, or would pay less than promised
export type AscendAnswer = 'done' | 'waiting' | 'no'
// quiet: it went without the message. lacking: they no longer have it. unreachable: nobody to give it to
export type GiftAnswer = 'sent' | 'quiet' | 'lacking' | 'unreachable'
type AnswerTo<Ask> = Ask extends { do: 'answer' } ? ConnectAnswer : Ask extends { do: 'ascend' } ? AscendAnswer : Ask extends { do: 'gift' } ? GiftAnswer : Ask extends { do: 'thank' } ? boolean : SiteAnswer

// past this the page has given up, so commandeer doesn't start: it would spend a draw nobody sees
export const SITE_JOB_MAX_AGE_MS = 8_000
const WAIT_MS = 20_000
const POLL_MS = 40

let queue: Queue | undefined
let listening = false

// with nobody listening, node ends the process on the first lost connection. it says so once, and not on every new try
function listen() {
  listening = true
  let down = false
  rawClient.on('ready', () => { down = false })
  rawClient.on('error', e => {
    if (!down) warn('site', `redis is down: ${e.message || e.code}`)
    down = true
  })
}

// undefined: commandeer or redis is down, or too slow
export async function askCommandeer<Ask extends SiteAsk>(ask: Ask, waitMs = WAIT_MS): Promise<AnswerTo<Ask> | undefined> {
  const deadline = Date.now() + waitMs
  if (!listening) listen()
  // while redis is down, add() would wait for it
  const connected = ensureRedisConnected().then(() => rawClient.isReady, () => false)
  if (!(await Promise.race([connected, sleep(waitMs, false, { ref: false })]))) return undefined
  queue ??= new Queue(SITE_QUEUE_NAME, { connection: createNodeRedisClient(rawClient), defaultJobOptions: DEFAULT_JOB_RETENTION })
  const { id } = await queue.add(ask.do, ask)
  // asking again is cheaper than QueueEvents, which keeps a connection reading for as long as the site is up
  while (Date.now() < deadline) {
    const job = await queue.getJob(id!)
    if (job?.finishedOn) return job.failedReason ? undefined : job.returnvalue
    // nobody took it, and from here on commandeer refuses it
    if (job && !job.processedOn && Date.now() - job.timestamp > SITE_JOB_MAX_AGE_MS) return undefined
    await sleep(POLL_MS)
  }
  return undefined
}
