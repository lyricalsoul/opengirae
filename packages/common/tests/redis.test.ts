import { test, expect, spyOn } from 'bun:test'
import net from 'node:net'
import { createClient } from 'redis'
import { rawClient, ensureRedisConnected } from '../redis'
import { redisAnswers } from '../health'

// @redis/client 6.1.0 kept a connection "ready" but never sent another command after two queued ones timed out. it left a commandeer idle in prod for 10 hours
test('a connection still works after queued commands time out', async () => {
  const sockets: net.Socket[] = []
  let stalled = false
  const server = net.createServer((socket) => {
    sockets.push(socket)
    socket.on('error', () => {})
    socket.on('data', (chunk) => {
      if (chunk.includes('stall')) { stalled = true; socket.pause(); return }
      if (chunk.includes('PING')) return void socket.write('+PONG\r\n')
      const commands = chunk.toString().match(/\*\d+\r\n/g)?.length ?? 0
      socket.write('+OK\r\n'.repeat(commands))
    })
  }).listen(0)
  const { port } = server.address() as net.AddressInfo
  const client = createClient({ url: `redis://127.0.0.1:${port}`, RESP: 2, commandOptions: { timeout: 200 } })
  client.on('error', () => {})
  await client.connect()

  void client.set('stall', 'x').catch(() => {})
  while (!stalled) await Bun.sleep(5)
  const burst = Array.from({ length: 12 }, () => client.set('k', 'x'.repeat(2_000_000)).then(() => 'sent', () => 'timed out'))
  const timedOut = await Promise.race([Promise.all(burst.slice(-2)), Bun.sleep(2000)])
  expect(timedOut).toEqual(['timed out', 'timed out'])

  let reached = false
  sockets.forEach(s => { s.removeAllListeners('data'); s.on('data', c => { if (c.includes('PING')) reached = true }); s.resume() })
  void client.ping().catch(() => {})
  for (let i = 0; i < 100 && !reached; i++) await Bun.sleep(10)
  expect(reached).toBe(true)

  client.destroy()
  sockets.forEach(s => s.destroy())
  server.close()
})

test('the health check fails when redis is connected but does not answer', async () => {
  await ensureRedisConnected()
  expect(await redisAnswers()).toBe(true)
  const ping = spyOn(rawClient, 'ping').mockImplementation((() => new Promise(() => {})) as never)
  try {
    expect(rawClient.isReady).toBe(true)
    expect(await redisAnswers(50)).toBe(false)
  } finally {
    ping.mockRestore()
  }
})
