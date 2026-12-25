import { test, expect } from 'bun:test'
import { join } from 'node:path'

const run = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'survive.ts'), ...args], { stdout: 'pipe', stderr: 'pipe' })
  const [out, code] = await Promise.all([child.stdout.text(), child.exited])
  return { out, code }
}

// one 503 from discord took the whole bot offline in production
test('a failed request is logged with its reason and the process goes on', async () => {
  const { out, code } = await run()
  expect(out).toContain('503')
  expect(out).toContain('still up')
  expect(code).toBe(0)
}, 20_000)

// a connection that stopped answering only comes back with a new process, and docker starts one
test('the process ends when redis no longer answers', async () => {
  const { out, code } = await run('redis-dead')
  expect(out).not.toContain('still up')
  expect(code).toBe(1)
}, 20_000)
