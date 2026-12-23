import { AsyncLocalStorage } from 'node:async_hooks'

export interface Row { what: string; detail: string; start: number; ms: number; kind?: 'wait' | 'query' | 'bad' }

export interface PlaygroundEvent {
  id: string
  parent?: string
  title: string
  command?: string
  who: string
  chat: string
  at: number
  rows: Row[]
  sent: object[]
  flag?: string
  error?: string
  // whether a handler ran, as opposed to the bot turning it away first
  ran?: boolean
  workflow?: string
  again?: object
}

export interface Flow { id: string; name: string; done: boolean; scope: Scope }
interface Scope { event: PlaygroundEvent }

export const events: PlaygroundEvent[] = []
export const flows = new Map<string, Flow>()
export const queries = new Map<string, { calls: number; total: number; max: number }>()
export const log: string[] = []

const scopes = new AsyncLocalStorage<Scope>()
const listeners = new Set<() => void>()
let lastEvent = 0

export const now = () => performance.timeOrigin + performance.now()
export const current = () => scopes.getStore()?.event
export const within = <T>(event: PlaygroundEvent, fn: () => T): T => scopes.run({ event }, fn)

export const onChange = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) }
export const changed = () => { for (const fn of listeners) fn() }

export function addEvent(e: Omit<PlaygroundEvent, 'id' | 'at' | 'rows' | 'sent'>): PlaygroundEvent {
  const event = { ...e, id: `e${++lastEvent}`, at: now(), rows: [], sent: [] }
  events.push(event)
  if (events.length > 200) events.shift()
  changed()
  return event
}

export function record(event: PlaygroundEvent, row: Row) {
  event.rows.push({ ...row, start: Math.max(0, row.start - event.at) })
  changed()
}

export async function timed<T>(what: string, detail: string, kind: Row['kind'], fn: () => Promise<T>): Promise<T> {
  const event = current()
  const start = now()
  let bad = false
  try {
    return await fn()
  } catch (e) {
    bad = true
    throw e
  } finally {
    const ms = now() - start
    if (kind === 'query') {
      const q = queries.get(detail) ?? { calls: 0, total: 0, max: 0 }
      queries.set(detail, { calls: q.calls + 1, total: q.total + ms, max: Math.max(q.max, ms) })
    }
    if (event) record(event, { what, detail, start, ms, kind: bad ? 'bad' : kind })
  }
}

const brief = (v: any): string => v && typeof v === 'object' ? [v.id, v.name ?? v.title ?? v.displayName].filter(x => x != null).join(' ') || 'object' : String(v)

// must run before any *DB class loads, they register their transactions on import
export function traceQueries(dataSource: any) {
  const register = dataSource.registerTransaction.bind(dataSource)
  dataSource.registerTransaction = (fn: any, config: any) => {
    const run = register(fn, config)
    return (...args: any[]) => timed('Query', config.name, 'query', () => run(...args))
  }
}

export function traceQueues(queues: any[]) {
  for (const queue of queues) {
    const add = queue.add.bind(queue)
    queue.add = (name: string, data: any, opts: any) => add(name, { ...data, playgroundEvent: current()?.id }, opts)
  }
}

export function traceWorker(worker: any, queue: string, before?: (event: PlaygroundEvent, data: any) => void, after?: (event: PlaygroundEvent, data: any) => void) {
  const run = worker.processFn
  worker.processFn = (job: any, ...rest: any[]) => {
    const { playgroundEvent, ...data } = job.data
    const event = events.find(e => e.id === playgroundEvent)
    if (!event) return run(job, ...rest)
    job.data = data

    return within(event, async () => {
      if (queue === 'responses') {
        if (!job.attemptsMade) event.sent.push(data)
        return run(job, ...rest)
      }
      const start = now()
      record(event, { what: 'Waited', detail: `${queue} queue`, start: job.timestamp, ms: start - Math.max(job.timestamp, event.at), kind: 'wait' })
      before?.(event, data)
      try {
        const result = await run(job, ...rest)
        after?.(event, data)
        return result
      } catch (e: any) {
        event.error = e.message
        event.flag = 'failed'
        record(event, { what: 'Failed', detail: e.message, start, ms: now() - start, kind: 'bad' })
        throw e
      }
    })
  }
}

export function traceCommands(commands: any[]) {
  for (const { module } of commands) {
    const subcommands = Object.values(module.subcommands ?? {}) as any[]
    const handlers = [...Object.values(module.pages ?? {}), ...Object.values(module.quickViews ?? {})] as any[]
    const methods = new Set<string>([
      ...(module.info.useWorkflow ? [] : ['execute']),
      ...subcommands.filter(s => !s.isWorkflow).map(s => s.methodName),
      ...handlers.map(h => h.methodName),
    ])
    for (const method of methods) {
      const run = module[method]
      module[method] = (...args: any[]) => {
        const event = current()
        if (event) {
          event.ran = true
          if (args[0]?.message && args[1]) recordArguments(event, args[1])
        }
        return timed('Ran', `${module.name}.${method}`, undefined, async () => run.apply(module, args))
      }
    }
  }
}

function recordArguments(event: PlaygroundEvent, args: object) {
  const detail = Object.entries(args).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} = ${brief(v)}`).join(', ')
  if (detail) record(event, { what: 'Read arguments', detail, start: now(), ms: 0 })
}

export function traceWorkflows(DBOS: any) {
  const start = DBOS.startWorkflow
  DBOS.startWorkflow = (target: any, params: any) => {
    const inner = start.call(DBOS, target, params)
    const track = async (name: string, args: any[], run: () => Promise<any>) => {
      const event = current()
      if (!event) return run()

      const id = params?.workflowID ?? Bun.randomUUIDv7()
      const flow: Flow = { id, name, done: false, scope: { event } }
      flows.set(id, flow)
      event.ran = true
      event.workflow ??= id
      if (args[0]?.message && args[1]) recordArguments(event, args[1])
      // its own scope: a later click moves the rest of the workflow under that click
      const handle = await scopes.run(flow.scope, () => timed('Started workflow', name, undefined, run))
      const finish = (error?: Error) => {
        flow.done = true
        if (error) {
          flow.scope.event.error = error.message
          flow.scope.event.flag = 'failed'
          record(flow.scope.event, { what: 'Workflow failed', detail: error.message, start: now(), ms: 0, kind: 'bad' })
        }
        changed()
      }
      handle.getResult().then(() => finish(), finish)
      return handle
    }
    return new Proxy(target, {
      apply: (fn, self, args) => track(fn.name, args, () => Reflect.apply(inner, self, args)),
      get: (_, method) => (...args: any[]) => track(`${target.name}.${String(method)}`, args, () => inner[method](...args)),
    })
  }
}

export function resumeFlow(event: PlaygroundEvent, workflowID: string) {
  event.ran = true
  const flow = flows.get(workflowID)
  if (flow) flow.scope.event = event
}

export function captureLog() {
  for (const method of ['log', 'warn', 'error'] as const) {
    const print = console[method]
    console[method] = (...args: any[]) => {
      print(...args)
      log.push(Bun.stripANSI(args.map(a => typeof a === 'string' ? a : Bun.inspect(a)).join(' ')).replace(/^\d{4}-\d\d-\d\dT/, '').replace(/^(\d\d:\d\d:\d\d)\.\d+Z/, '$1'))
      if (log.length > 300) log.shift()
    }
  }
}
