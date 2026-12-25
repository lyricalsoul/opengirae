// what a failed request does to the process; survive.test.ts runs it in a process of its own
import { rawClient } from '@girae/common/queue'
import { surviveFailures } from '../survive'

surviveFailures(50)
if (process.argv[2] === 'redis-dead') Object.assign(rawClient, { ping: () => new Promise(() => {}) })
void Promise.reject(Object.assign(new Error('Failed to send request to discord.'), { cause: { status: 503 } }))
await Bun.sleep(1000)
console.log('still up')
process.exit(0)
