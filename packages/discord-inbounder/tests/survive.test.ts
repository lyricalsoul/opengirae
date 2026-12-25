import { test, expect } from 'bun:test'
import { join } from 'node:path'

const run = async (file: string, ...args: string[]) => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, file), ...args], { stdout: 'pipe', stderr: 'pipe' })
  const [out, code] = await Promise.all([child.stdout.text(), child.exited])
  return { out, code }
}

// one 503 from discord took the whole bot offline in production
test('a failed request is logged with its reason and the process goes on', async () => {
  const { out, code } = await run('survive.ts')
  expect(out).toContain('503')
  expect(out).toContain('still up')
  expect(code).toBe(0)
}, 20_000)

// a connection that stopped answering only comes back with a new process, and docker starts one
test('the process ends when redis no longer answers', async () => {
  const { out, code } = await run('survive.ts', 'redis-dead')
  expect(out).not.toContain('still up')
  expect(code).toBe(1)
}, 20_000)

test('a healthy connection to discord is left alone', async () => {
  expect(await run('watch.ts', 'healthy')).toMatchObject({ code: 0, out: expect.stringContaining('still up true') })
}, 20_000)

// the library gives up on these, and the process stayed on with nobody listening
test('the process ends when discord closes the connection for good', async () => {
  expect((await run('watch.ts', 'fatal')).code).toBe(1)
}, 20_000)

// the library reconnects with no pause, which is also how a bot spends its 1000 daily logins
test('the process ends when the connection keeps dropping', async () => {
  expect((await run('watch.ts', 'refuses')).code).toBe(1)
}, 20_000)
