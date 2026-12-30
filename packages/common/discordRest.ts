// discord gives an interaction 15 minutes and a click 3 seconds, and a channel only sends one of these at a time
const TIMEOUT_MS = 20_000
const UPLOAD_TIMEOUT_MS = 90_000

type Request = { method: any; route: string; requestBodyOptions?: any; reject(reason: { ok: false; status: number; error: string }): void }
type Rest = {
  token: string
  queues: Map<string, { handleCompletedRequest(headers: { max?: number }): void }>
  createRequestBody(method: any, options?: any): any
  sendRequest(request: any): Promise<void>
  simplifyUrl(route: string, method: any): string
}

// the library counts a request when it starts and only gives it back when discord answers. one that got no answer left its channel
// waiting forever, and every message sent there after it. and with no time limit, a silent server does the same for minutes
export function withTimeouts<T>(manager: T & Rest, { timeoutMs = TIMEOUT_MS, uploadTimeoutMs = UPLOAD_TIMEOUT_MS } = {}): T {
  // bound, because inside them the library uses `this`
  const createRequestBody = manager.createRequestBody.bind(manager)
  const sendRequest = manager.sendRequest.bind(manager)
  manager.createRequestBody = (method, options) =>
    ({ ...createRequestBody(method, options), signal: AbortSignal.timeout(options?.files ? uploadTimeoutMs : timeoutMs) })
  manager.sendRequest = async (request: Request) => {
    try {
      await sendRequest(request)
    } catch (e) {
      const owner = request.requestBodyOptions?.headers?.authorization ?? `Bot ${manager.token}`
      manager.queues.get(`${owner}${manager.simplifyUrl(request.route, request.method)}`)?.handleCompletedRequest({ max: 0 })
      // when the answer stops halfway the library doesn't tell who asked. telling twice does nothing
      request.reject({ ok: false, status: 999, error: String(e) })
      throw e
    }
  }
  return manager
}
