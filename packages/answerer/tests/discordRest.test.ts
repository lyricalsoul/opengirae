import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { createRestManager } from '@discordeno/rest'
import { withTimeouts } from '@girae/common/discordRest'

// the real library against a discord that fails in the ways a network does
type Mode = 'ok' | 'drops' | 'silent' | 'stops halfway'
let mode: Mode = 'ok'
let server: Bun.TCPSocketListener<undefined>
const realFetch = fetch
const sockets = new Set<{ end(): void }>()

beforeAll(() => {
  server = Bun.listen<undefined>({
    hostname: 'localhost', port: 0,
    socket: {
      open(s) { sockets.add(s) },
      data(s) {
        if (mode === 'drops') s.end()
        if (mode === 'ok') s.end('HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 10\r\nconnection: close\r\n\r\n{"id":"5"}')
        if (mode === 'stops halfway') s.write('HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 10\r\n\r\n{"id"')
      },
    },
  })
  globalThis.fetch = ((_: unknown, init: RequestInit) => realFetch(`http://localhost:${server.port}/`, { ...init, keepalive: false })) as never
})
afterEach(() => { mode = 'ok' })
afterAll(() => {
  globalThis.fetch = realFetch
  for (const s of sockets) s.end()
  server.stop(true)
})

const quiet = { debug() {}, info() {}, warn() {}, error() {}, fatal() {} }
const discord = () => withTimeouts(createRestManager({ token: 'MQ.local.local', logger: quiet as never }), { timeoutMs: 300, uploadTimeoutMs: 300 })
const answered = (sending: Promise<unknown>) =>
  Promise.race([sending.then(() => 'sent', () => 'failed'), Bun.sleep(2500).then(() => 'no answer')])

for (const failure of ['drops', 'silent', 'stops halfway'] as const) {
  test(`a server that ${failure === 'silent' ? 'says nothing' : failure} fails that message, and the channel goes on`, async () => {
    const rest = discord()
    for (let i = 0; i < 3; i++) {
      mode = failure
      expect(await answered(rest.sendMessage(1n, { content: 'x' }))).toBe('failed')
    }
    mode = 'ok'
    expect(await answered(rest.sendMessage(1n, { content: 'x' }))).toBe('sent')
    expect(await answered(rest.sendMessage(1n, { content: 'x', files: [{ name: 'a.png', blob: new Blob(['x']) }] }))).toBe('sent')
  }, 15_000)
}

test('the messages already waiting for the channel go out too', async () => {
  const rest = discord()
  mode = 'silent'
  const all = [1, 2, 3].map(i => answered(rest.sendMessage(1n, { content: String(i) })))
  await Bun.sleep(100)
  mode = 'ok'
  expect(await Promise.all(all)).toEqual(['failed', 'sent', 'sent'])
}, 15_000)
