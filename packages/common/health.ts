import { rawClient } from './queue'
import { info } from './logger'

// asks instead of trusting isReady: a connection can look ready and never answer again
export const redisAnswers = (timeoutMs = 2000) =>
    Promise.race([rawClient.ping().then(() => true, () => false), Bun.sleep(timeoutMs).then(() => false)])

export async function healthResponse(): Promise<Response> {
    return await redisAnswers() ? new Response('OK') : new Response('Redis is not answering', { status: 503 })
}

export function startHealthServer(port: number): void {
    Bun.serve({
        port,
        hostname: '0.0.0.0',
        fetch(req) {
            if (new URL(req.url).pathname !== '/health') return new Response('Not Found', { status: 404 })
            return healthResponse()
        },
    })
    info('health', `listening on :${port}/health`)
}
