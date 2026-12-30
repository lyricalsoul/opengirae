import { test, expect } from 'bun:test'

// one that isn't when the import ends can time out while the commands load, and then every reply of that process fails
test('every queue is ready as soon as it is imported', async () => {
  const script = `import * as q from '${import.meta.dir}/../queue/index.ts'
    console.log(Object.values(q).filter(v => v?.constructor?.name === 'Queue').map(v => v.connection.status).join())
    process.exit(0)`
  const proc = Bun.spawn([process.execPath, '-e', script], { cwd: import.meta.dir, env: { ...process.env }, stderr: 'inherit' })
  expect((await new Response(proc.stdout).text()).trim()).toBe(Array(7).fill('ready').join())
}, 15_000)
