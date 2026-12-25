import { redisAnswers } from '@girae/common/health'
import { error } from '@girae/common/logger'

// docker starts a new process, which is what recovers from anything we can't
function quit(reason: string) {
  error('discord-inbounder', `${reason}, exiting`)
  process.exit(1)
}

// one failed request must not take the bot offline. a redis connection that stopped answering only recovers with a new process, so then it does end
export function surviveFailures(redisTimeoutMs = 10_000) {
  process.on('unhandledRejection', async (e) => {
    error('discord-inbounder', `${e} ${Bun.inspect((e as Error)?.cause)}`)
    if (!await redisAnswers(redisTimeoutMs)) quit('redis is not answering')
  })
}

type Shards = Map<number, { isOpen(): boolean; heart: { lastAck?: number; interval: number } }>

// a socket can stay open with nobody on the other side, so the answers to our heartbeats count too
export const isConnected = (shards: Shards) =>
  shards.size > 0 && [...shards.values()].every(({ isOpen, heart }, i, all) =>
    isOpen.call(all[i]) && Date.now() - (heart.lastAck ?? 0) < heart.interval * 2.5)

const MAX_DROPS_PER_MINUTE = 10

// the library gives up on some closes and reconnects with no pause after others. discord allows 1000 logins a day, and 3 minutes keeps us well below
export function watchConnection(connected: () => boolean, { offlineMs = 3 * 60_000, checkMs = 5000 } = {}) {
  let lastSeen = Date.now()
  setInterval(() => {
    if (connected()) lastSeen = Date.now()
    else if (Date.now() - lastSeen > offlineMs) quit('no connection to discord')
  }, checkMs)

  let drops: number[] = []
  return {
    disconnected() {
      drops = [...drops.filter(at => Date.now() - at < 60_000), Date.now()]
      if (drops.length >= MAX_DROPS_PER_MINUTE) quit('discord keeps closing the connection')
    },
  }
}
