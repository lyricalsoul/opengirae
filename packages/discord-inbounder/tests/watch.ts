// a gateway of our own, that misbehaves as told; survive.test.ts runs it in a process of its own
import { createGatewayManager } from 'discordeno'
import { isConnected, surviveFailures, watchConnection } from '../survive'

const mode = process.argv[2]
let connections = 0
const server = Bun.serve({
  port: 0,
  fetch: (req, s) => s.upgrade(req) ? undefined : new Response(),
  websocket: {
    open(ws) {
      connections++
      if (mode === 'refuses' && connections > 1) return void setTimeout(() => ws.close(1011), 10)
      // under a second or so, the library allows itself 0 requests and loops forever
      ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 2000 }, s: null, t: null }))
    },
    message(ws, raw) {
      const { op } = JSON.parse(String(raw))
      if (op === 1) ws.send(JSON.stringify({ op: 11, d: null, s: null, t: null }))
      if (op !== 2) return
      ws.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 's', resume_gateway_url: `ws://localhost:${server.port}` } }))
      if (mode !== 'healthy') setTimeout(() => ws.close(mode === 'fatal' ? 4004 : 1011), 300)
    },
  },
})
const quiet = { debug() {}, info() {}, warn() {}, error() {}, fatal() {} } as never
surviveFailures()
const watch = { offlineMs: 700, checkMs: 50 }
const gateway = createGatewayManager({
  token: 'x', intents: 1, logger: quiet, events: { disconnected: () => watchdog.disconnected() },
  connection: { url: `ws://localhost:${server.port}`, shards: 1, sessionStartLimit: { total: 1, remaining: 1, resetAfter: 1, maxConcurrency: 1 } },
})
const watchdog = watchConnection(() => isConnected(gateway.shards), watch)
void gateway.spawnShards()
await Bun.sleep(2500)
console.log('still up', isConnected(gateway.shards))
process.exit(0)
