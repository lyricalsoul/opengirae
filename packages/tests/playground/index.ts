import { mkdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { playgroundEnv } from './env'
import { addEvent, captureLog, events, flows, log, onChange, queries, record, resumeFlow, traceCommands, traceQueries, traceQueues, traceWorker, traceWorkflows, within, now } from './trace'

const port = Number(process.env.PLAYGROUND_PORT ?? 4500)
const dittoUrl = process.env.DITTO_URL
try {
  Object.assign(process.env, playgroundEnv(process.env, port))
} catch (e: any) {
  console.error(e.message)
  process.exit(1)
}
captureLog()

const FILES = join(tmpdir(), 'girae-playground')
mkdirSync(FILES, { recursive: true })

const GROUP = '-1000000000001'
let ready = false

const json = (body: unknown, status = 200) => Response.json(body, { status })
const refuse = (message: string, status = 400) => json({ error: message }, status)

async function saveFile(name: string, req: Request) {
  await Bun.write(join(FILES, basename(name)), await req.arrayBuffer())
}

function serveFile(name: string) {
  const file = Bun.file(join(FILES, basename(name)))
  const type = /^(image\/(png|jpeg|webp|gif)|video\/|audio\/)/.test(file.type) ? file.type : 'application/octet-stream'
  return new Response(file, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff' } })
}

// takes the port before touching the queues, so a second copy stops here
const server = Bun.serve({
  port,
  hostname: 'localhost',
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url)
    const origin = req.headers.get('origin')
    // any page open in the browser can reach localhost: only our own may
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || (origin && origin !== url.origin)) return refuse('not allowed', 403)

    const path = url.pathname
    if (path.startsWith('/s3/files/')) {
      if (req.method !== 'PUT') return serveFile(path)
      await saveFile(path, req)
      return new Response(null, { headers: { etag: '"playground"' } })
    }
    if (path === '/') return new Response(Bun.file(join(import.meta.dir, 'page.html')))
    if (!ready) return refuse('still starting', 503)
    try {
      return await api.handle(req, url)
    } catch (e: any) {
      return refuse(e.message, e.status ?? 500)
    }
  },
})

const { installTelegram, messages, clicks, addMessage } = await import('./telegram')
installTelegram()

const { db, dataSource } = await import('@girae/database/index')
traceQueries(dataSource)

const queueModule = await import('@girae/common/queue')
const { commandQueue, responseQueue, resumeQueue, quickViewQueue, pageQueue, uploadQueue, rawClient } = queueModule
const QUEUES = { commands: commandQueue, responses: responseQueue, resume: resumeQueue, pages: pageQueue, quickviews: quickViewQueue, uploads: uploadQueue }
// left over from an earlier run of this same playground: the queue names carry its port
await Promise.all(Object.values(QUEUES).map(q => q.obliterate({ force: true })))
traceQueues(Object.values(QUEUES))

const { DBOS } = await import('@girae/common/dbos')
await import('@girae/commandeer/services')
await import('@girae/commandeer/loaders/hooks')
await import('@girae/database/storefront')
const { listCommands, findCommand } = await import('@girae/commandeer/loaders/commands')
const { STAFF_GROUP_CHAT_ID } = await import('@girae/commandeer/services/guards')
const { processCommand } = await import('@girae/common/inbound/handler')
const { processCallback } = await import('@girae/common/inbound/callback')
const { getDittoMetadata } = await import('@girae/common/ditto')
const { commitShortSha } = await import('@girae/common/version')
const { sql, eq, or, and, ilike } = await import('drizzle-orm')
const { users, linkedAccounts } = await import('@girae/database/schemas/users')

DBOS.setConfig({ name: 'openGIRAÊ-playground', systemDatabaseUrl: process.env.DBOS_SYSTEM_DATABASE_URL!, systemDatabasePoolSize: 5 })
await DBOS.launch()
// the messages these were waiting on are gone with the last run
const stale = await DBOS.listWorkflows({ status: 'PENDING', executorId: DBOS.executorID, loadInput: false, loadOutput: false })
if (stale.length) await DBOS.cancelWorkflows(stale.map(w => w.workflowID))

const workers = await import('@girae/commandeer/worker')
const { worker: responseWorker } = await import('@girae/answerer/index')

traceCommands(listCommands())
traceWorkflows(DBOS)
traceWorker(workers.commandWorker, 'commands', (event, data) => {
  event.command = findCommand(data.name)?.module.info.name
}, (event, data) => {
  if (event.ran) return
  event.flag = 'not run'
  record(event, { what: 'Not run', detail: event.command ? 'stopped by a guard, the arguments or the account check' : `there is no /${data.name}`, start: now(), ms: 0, kind: 'bad' })
})
traceWorker(workers.pageWorker, 'pages')
traceWorker(workers.quickViewWorker, 'quickviews')
traceWorker(workers.uploadWorker, 'uploads')
traceWorker(workers.resumeWorker, 'resume', (event, data) => {
  resumeFlow(event, data.workflowID)
  record(event, { what: 'Resumed workflow', detail: data.eventName, start: now(), ms: 0 })
})
traceWorker(responseWorker, 'responses')

const files = new Map<unknown, string>()
const commandsDir = join(import.meta.dir, '../../commandeer/commands')
for (const file of new Bun.Glob('**/*.ts').scanSync({ cwd: commandsDir, absolute: true })) {
  files.set((await import(file)).default, relative(join(commandsDir, '../../..'), file))
}

const unique = (names: string[]) => [...new Set(names)]

function describe({ module, category, guards }: ReturnType<typeof listCommands>[number]) {
  const m = module as any
  const args = (method: string) => (m.commandArguments?.[method] ?? []).map((a: any) => `${a.name}, ${a.type.toLowerCase().replaceAll('_', ' ')}, ${a.nullable ? 'optional' : 'required'}`)
  const subcommands = [...new Map(Object.values(m.subcommands ?? {}).map((s: any) => [s.name, s])).values()] as any[]
  return {
    name: m.info.name, description: m.info.description, usage: m.info.usage, aliases: m.info.aliases ?? [], category, guards,
    workflow: !!m.info.useWorkflow, file: files.get(module), args: args('execute'),
    subcommands: subcommands.map(s => ({ name: s.name, description: s.description, workflow: !!s.isWorkflow, args: args(s.methodName) })),
    pages: Object.entries(m.pages ?? {}).map(([name, p]: any) => ({ name, restricted: p.restricted })),
    quickViews: unique(Object.keys(m.quickViews ?? {})),
  }
}

async function findUsers(query: string, platformId?: string) {
  const match = platformId ? eq(linkedAccounts.platformId, platformId)
    : /^\d+$/.test(query) ? or(sql`${users.id}::text = ${query}`, eq(linkedAccounts.platformId, query))
    : ilike(users.displayName, `%${query}%`)
  return db.select({ id: users.id, name: users.displayName, admin: users.isAdmin, platformId: linkedAccounts.platformId })
    .from(users).innerJoin(linkedAccounts, eq(linkedAccounts.userId, users.id))
    .where(and(eq(linkedAccounts.platform, 'telegram'), match)).orderBy(users.id).limit(20)
}

async function userOrThrow(platformId: string) {
  const [user] = await findUsers('', String(platformId))
  if (!user) throw Object.assign(new Error('No such Telegram user in the local database'), { status: 400 })
  return user
}

const chatName = (id: string) => id === GROUP ? 'the group' : id === STAFF_GROUP_CHAT_ID ? 'the staff group' : 'a direct message'
const resolveChat = (chat: string, userId: string) => chat === 'staff' ? STAFF_GROUP_CHAT_ID : chat === 'dm' ? userId : GROUP

interface Attachment { url: string; kind: 'photo' | 'video'; size: number }

const mediaFields = (m?: { kind: string; url: string; size?: number }) => m?.url && m.kind !== 'audio'
  ? { photoUrl: m.url, isVideo: m.kind === 'video', isAnimatedPhoto: /\.gif$/i.test(m.url), fileSizeBytes: m.size }
  : {}

const escapeHtml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const plainText = (html: string) => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')

async function send(body: { user: string; chat: string; text: string; file?: Attachment; replyTo?: string }) {
  const user = await userOrThrow(body.user)
  const text = String(body.text ?? '').trim()
  if (!text && !body.file) return refuse('Nothing to send')

  const chat = { id: resolveChat(body.chat, user.platformId), title: 'Playground' }
  const target = messages.find(m => m.id === body.replyTo && m.chatId === chat.id)
  const event = addEvent({ title: text || 'attachment', who: user.name, chat: chatName(chat.id), again: body })
  const message = addMessage({ chatId: chat.id, from: 'user', name: user.name, userId: user.platformId, html: escapeHtml(text), media: body.file, event: event.id, replyTo: target?.id })

  await within(event, () => processCommand({
    id: message.id, content: text, chat, platform: 'telegram', timestamp: new Date(),
    author: { id: user.platformId, name: user.name, avatarUrl: '' },
    ...mediaFields(body.file),
    replyTo: target && {
      id: target.id, content: plainText(target.html), chat, platform: 'telegram', timestamp: new Date(),
      author: { id: target.userId, name: target.name, avatarUrl: '' },
      ...mediaFields(target.media),
    },
  }))
  // plain text only goes somewhere when a workflow asked this person for it
  if (!text.startsWith('/') && !(await resumeQueue.getJobs(['waiting', 'active', 'completed'], 0, 20)).some(j => j.data.messageId === message.id)) {
    event.flag = 'ignored'
    record(event, { what: 'Ignored', detail: 'nothing was waiting for text from this person here', start: now(), ms: 0 })
  }
  return json({ event: event.id })
}

async function click(body: { user: string; message: string; data: string }) {
  const user = await userOrThrow(body.user)
  const message = messages.find(m => m.id === body.message && !m.deleted)
  const button = message?.buttons?.flat().find(b => b.data === body.data)
  if (!message || !button?.data) return refuse('That button is gone')
  if (!message.chatId.startsWith('-') && message.chatId !== user.platformId) return refuse('That is a direct message to someone else, so this person would not see it')

  const parent = events.find(e => e.id === message.event)
  const event = addEvent({ parent: parent?.parent ?? parent?.id, command: parent?.command, title: button.text, who: user.name, chat: chatName(message.chatId) })
  const id = Bun.randomUUIDv7()
  clicks.set(id, message.id)
  for (const m of messages) delete m.popup
  await within(event, () => processCallback(button.data!, user.platformId, id, 'telegram', message.chatId, message.id, user.name))
  return json({ event: event.id })
}

const snapshot = () => ({
  messages: messages.map(m => ({ ...m, chat: chatName(m.chatId) })),
  events: events.map(e => ({ ...e, waiting: !!e.workflow && !flows.get(e.workflow)?.done })),
})

function stream() {
  let stop = () => {}
  const body = new ReadableStream({
    start(controller) {
      let timer: Timer | undefined
      const push = () => { timer = undefined; controller.enqueue(`data: ${JSON.stringify(snapshot())}\n\n`) }
      const off = onChange(() => { timer ??= setTimeout(push, 40) })
      stop = () => { off(); clearTimeout(timer) }
      push()
    },
    cancel: () => stop(),
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
}

async function waitingFlows() {
  return Promise.all([...flows.values()].filter(f => !f.done).map(async f => {
    const [steps, ttl, done] = await Promise.all([rawClient.hGetAll(`workflow:${f.id}`), rawClient.ttl(`workflow:${f.id}`), DBOS.listWorkflowSteps(f.id)])
    const asked = await Promise.all(Object.entries(steps).map(async ([event, raw]) => {
      const { authorIds, restricted } = JSON.parse(raw)
      const people = restricted === 'author' ? (await Promise.all(authorIds.map((id: string) => findUsers('', id)))).flat().map(u => u.name) : ['anyone']
      return { event, people }
    }))
    return { id: f.id, name: f.name, asked, secondsLeft: ttl, steps: (done ?? []).map(s => s.name) }
  }))
}

async function system() {
  const pool = (db as any).$client
  const dbUrl = new URL(process.env.DATABASE_URL!)
  const [counts, waiting, applied, journal, ditto] = await Promise.all([
    Promise.all(Object.entries(QUEUES).map(async ([name, q]) => ({ name, ...await q.getJobCounts('waiting', 'prioritized', 'active', 'delayed', 'completed', 'failed') }))),
    waitingFlows(),
    db.execute(sql`select max(created_at) as last from drizzle.__drizzle_migrations`).then(r => Number((r.rows[0] as any).last), () => null),
    Bun.file(join(import.meta.dir, '../../../drizzle/meta/_journal.json')).json(),
    getDittoMetadata(),
  ])
  const allWorkers: Record<string, any> = { commands: workers.commandWorker, pages: workers.pageWorker, quickviews: workers.quickViewWorker, resume: workers.resumeWorker, uploads: workers.uploadWorker, responses: responseWorker }
  return {
    commandeer: {
      uptime: Math.floor(process.uptime()), pid: process.pid, commit: commitShortSha, commands: listCommands().length, log,
      workers: counts.map((c: any) => ({ name: c.name, busy: c.active, atOnce: allWorkers[c.name].concurrency, done: c.completed, failed: c.failed })),
    },
    queues: { server: new URL(process.env.REDIS_URL!).host, suffix: process.env.BULLMQ_QUEUE_SUFFIX, counts },
    workflows: waiting,
    database: {
      server: `${dbUrl.host}${dbUrl.pathname}`, open: pool.totalCount, busy: pool.totalCount - pool.idleCount, max: pool.options.max,
      pending: applied === null ? null : journal.entries.filter((e: any) => e.when > applied).length,
      queries: [...queries].map(([name, q]) => ({ name, calls: q.calls, average: q.total / q.calls, max: q.max })).sort((a, b) => b.max - a.max).slice(0, 15),
    },
    images: { server: dittoUrl ? new URL(dittoUrl).host : null, engine: ditto && `${ditto.name} (${ditto.engine})`, themes: ditto?.themes ?? [] },
  }
}

async function upload(req: Request) {
  const type = req.headers.get('content-type') ?? ''
  const ext = type.match(/^(?:image|video)\/([a-z0-9]+)$/)?.[1]
  if (!ext) return refuse('Only images and videos can be attached')
  const name = `${Bun.randomUUIDv7()}.${ext}`
  await saveFile(name, req)
  return json({ url: `${process.env.S3_PUBLIC_URL}/${name}`, kind: type.startsWith('video') ? 'video' : 'photo', size: Bun.file(join(FILES, name)).size })
}

const api = {
  async handle(req: Request, url: URL): Promise<Response> {
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /events': return stream()
      case 'GET /state': return json(snapshot())
      case 'GET /system': return json(await system())
      case 'GET /commands': return json(listCommands().map(describe).sort((a, b) => a.name.localeCompare(b.name)))
      case 'GET /users': return json(await findUsers(url.searchParams.get('q') ?? ''))
      case 'POST /send': return send(await req.json() as any)
      case 'POST /click': return click(await req.json() as any)
      case 'POST /upload': return upload(req)
      default: return refuse('not found', 404)
    }
  },
}

ready = true
console.log(`playground is ready at http://localhost:${server.port}`)
