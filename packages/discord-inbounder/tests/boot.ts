// what index.ts loads before it connects to discord; boot.test.ts runs it in a process of its own
import '@girae/common/inbound/callback'
import { rawClient } from '@girae/common/queue'
import { findCommand } from '@girae/commandeer/loaders/commands'

await Bun.sleep(300)
const clients = await rawClient.sendCommand(['CLIENT', 'LIST']) as unknown as string
const mine = Buffer.from(`{responses-${process.env.BULLMQ_QUEUE_SUFFIX}}`).toString('base64')
console.log(JSON.stringify({ loaded: !!findCommand('girar'), listeners: clients.split('\n').filter(c => c.includes(`name=bull:${mine}:qe`)).length }))
process.exit(0)
