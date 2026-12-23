import { test, expect } from 'bun:test'
import { join } from 'node:path'

// in production this crashed on every start (the commands loaded before the redis connection was ready), and the reply listener it opened without needing one used a whole cpu core
test('loads the commands without crashing and without listening for replies', async () => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'boot.ts')], {
    env: { ...process.env, BULLMQ_QUEUE_SUFFIX: `boot-${process.pid}` },
    stdout: 'pipe', stderr: 'pipe',
  })
  const [out, err] = await Promise.all([child.stdout.text(), child.stderr.text()])
  expect(err).not.toContain('Error')
  expect(JSON.parse(out.trim().split('\n').at(-1)!)).toEqual({ loaded: true, listeners: 0 })
}, 20_000)
