import { DBOS } from "@girae/common/dbos"

// Starts the real commandeer and answerer workers, for tests and the playground; every DBOS step must be imported before DBOS.launch() or it throws.
export async function bootstrapCommandeerWorkers(name = 'openGIRAÊ-test') {
  if (!DBOS.isInitialized()) {
    await import("@girae/commandeer/services")
    // only cron and the website use these, so nothing above loads them
    await import("@girae/database/storefront")
    await import("@girae/database/tradeBrowse")
    await import("@girae/database/reports")
    await import("@girae/database/chat")
    await import("@girae/database/stats")
    await import("@girae/database/playerSessions")
    await import("@girae/database/webAccounts")
    await import("@girae/commandeer/services/users/webAccounts")
    DBOS.setConfig({
      name,
      systemDatabaseUrl: process.env.DBOS_SYSTEM_DATABASE_URL!,
      systemDatabasePoolSize: 5,
    })
    await DBOS.launch()
  }

  const commandeer = await import("@girae/commandeer/worker")
  const answerer = await import("@girae/answerer/index")
  return { ...commandeer, responseWorker: answerer.worker }
}
