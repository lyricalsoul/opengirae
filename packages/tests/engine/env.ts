const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// the overrides that keep a test run or a playground on this machine; throws if the database or redis are anywhere else.
// blanks instead of deletes: @girae/database loads .env again and would refill a missing variable.
export function isolatedEnv(env: Record<string, string | undefined>, name: `${'test' | 'playground'}-${number}`, port: number): Record<string, string> {
  for (const key of ['DATABASE_URL', 'DBOS_SYSTEM_DATABASE_URL', 'REDIS_URL']) {
    const url = URL.parse(env[key] ?? '')
    // pg lets ?host= win over the host in the url
    if (!url || !LOCAL_HOSTS.has(url.hostname) || url.searchParams.has('host')) {
      throw new Error(`${key} must point at localhost, tests and the playground write to it (now: ${url?.hostname || 'not set'})`)
    }
  }

  // its own system database, or it would pick up the half-finished workflows of the dev bot
  const dbos = new URL(env.DBOS_SYSTEM_DATABASE_URL!)
  dbos.pathname = `${dbos.pathname.replace(/_(test|playground)$/, '')}_${name.split('-')[0]}`

  return {
    DBOS_SYSTEM_DATABASE_URL: dbos.href,
    DBOS__VMID: name,
    BULLMQ_QUEUE_SUFFIX: name,
    TELEGRAM_TOKEN: '1:local',
    DISCORD_TOKEN: 'MQ.local.local',
    DOKPLOY_PROD_WEBHOOK_URL: '',
    GENERATED_MEDIA_DIR: '',
    // no test can send an email
    MAIL_API_KEY: '',
    MAIL_FROM: '',
    MAIL_TO_CONSOLE: '',
    // uploads land in a temp folder, see files.ts
    S3_ENDPOINT: `http://localhost:${port}/s3`,
    S3_BUCKET: 'files',
    S3_ACCESS_KEY_ID: 'local',
    S3_SECRET_ACCESS_KEY: 'local',
    S3_PUBLIC_URL: `http://localhost:${port}/s3/files`,
    // for the health server of the answerer; 0 takes any free port
    PORT: '0',
  }
}
