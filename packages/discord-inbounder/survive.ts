import { redisAnswers } from '@girae/common/health'
import { error } from '@girae/common/logger'

// one failed request must not take the bot offline. a redis connection that stopped answering only recovers with a new process, so then it does end
export function surviveFailures(redisTimeoutMs = 10_000) {
  process.on('unhandledRejection', async (e) => {
    error('discord-inbounder', `${e} ${Bun.inspect((e as Error)?.cause)}`)
    if (await redisAnswers(redisTimeoutMs)) return
    error('discord-inbounder', 'redis is not answering, exiting')
    process.exit(1)
  })
}
