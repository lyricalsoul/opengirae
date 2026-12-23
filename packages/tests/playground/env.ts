const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// the overrides that keep a playground on this machine; throws if the database or redis are anywhere else.
// blanks instead of deletes: @girae/database loads .env again and would refill a missing variable.
export function playgroundEnv(env: Record<string, string | undefined>, port: number): Record<string, string> {
  for (const key of ['DATABASE_URL', 'DBOS_SYSTEM_DATABASE_URL', 'REDIS_URL']) {
    const url = URL.parse(env[key] ?? '')
    // pg lets ?host= win over the host in the url
    if (!url || !LOCAL_HOSTS.has(url.hostname) || url.searchParams.has('host')) {
      throw new Error(`${key} must point at localhost, the playground writes to it (now: ${url?.hostname || 'not set'})`)
    }
  }

  // its own system database, or it would pick up the half-finished workflows of the dev bot
  const dbos = new URL(env.DBOS_SYSTEM_DATABASE_URL!)
  dbos.pathname += '_playground'

  return {
    DBOS_SYSTEM_DATABASE_URL: dbos.href,
    DBOS__VMID: `playground-${port}`,
    BULLMQ_QUEUE_SUFFIX: `playground-${port}`,
    TELEGRAM_TOKEN: '1:playground',
    DISCORD_TOKEN: 'MQ.playground.playground',
    DOKPLOY_PROD_WEBHOOK_URL: '',
    // uploads land in a temp folder that this same server hands out again
    S3_ENDPOINT: `http://localhost:${port}/s3`,
    S3_BUCKET: 'files',
    S3_ACCESS_KEY_ID: 'playground',
    S3_SECRET_ACCESS_KEY: 'playground',
    S3_PUBLIC_URL: `http://localhost:${port}/s3/files`,
    // the answerer opens a health server on this; 0 takes any free port
    PORT: '0',
  }
}
