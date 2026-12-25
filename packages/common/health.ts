import { rawClient } from './queue'
import { info } from './logger'

// asks instead of trusting isReady: a connection can look ready and never answer again
export const redisAnswers = (timeoutMs = 2000) =>
    Promise.race([rawClient.ping().then(() => true, () => false), Bun.sleep(timeoutMs).then(() => false)])

export async function healthResponse(connected = () => true): Promise<Response> {
    if (!connected()) return new Response('Not connected to the platform', { status: 503 })
    return await redisAnswers() ? new Response('OK') : new Response('Redis is not answering', { status: 503 })
}

export function startHealthServer(port: number, connected?: () => boolean): void {
    Bun.serve({
        port,
        hostname: '0.0.0.0',
        fetch(req) {
            if (new URL(req.url).pathname !== '/health') return new Response('Not Found', { status: 404 })
            return healthResponse(connected)
        },
    })
    info('health', `listening on :${port}/health`)
}
