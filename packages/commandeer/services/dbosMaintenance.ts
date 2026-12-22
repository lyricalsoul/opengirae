import { DBOS } from '@dbos-inc/dbos-sdk'
import { Pool } from 'pg'
import { sql } from 'drizzle-orm'
import { db } from '@girae/database/index'
import { info } from '@girae/common/logger'

const systemPool = new Pool({ connectionString: process.env.DBOS_SYSTEM_DATABASE_URL })
const KEEP_MS = 3 * 24 * 60 * 60 * 1000

// DBOS only resumes a workflow on the code version that started it, so a deploy leaves this worker's half-finished ones PENDING forever. Cancelling them frees their locks and lets the daily cleanup remove them.
export async function cancelStrandedWorkflows(): Promise<void> {
  const pending = await DBOS.listWorkflows({ status: 'PENDING', executorId: DBOS.executorID, loadInput: false, loadOutput: false })
  const stranded = pending.filter(w => w.applicationVersion !== DBOS.applicationVersion).map(w => w.workflowID)
  if (stranded.length === 0) return
  await DBOS.cancelWorkflows(stranded)
  info('commandeer', `Cancelled ${stranded.length} workflows started by a previous version`)
}

export async function deleteOldDbosRecords(now: Date): Promise<void> {
  const cutoff = now.getTime() - KEEP_MS
  const workflows = await systemPool.query(
    `DELETE FROM dbos.workflow_status WHERE created_at < $1 AND status NOT IN ('PENDING', 'ENQUEUED', 'DELAYED')`,
    [cutoff],
  )
  // one row per transaction ever run inside a workflow, only read if that workflow replays. Nothing stays replayable this long: prompts expire after an hour.
  const transactions = await db.execute(sql`DELETE FROM dbos.transaction_completion WHERE created_at < ${cutoff}`)
  info('cron', `Cleaned up ${workflows.rowCount} old DBOS workflows (and their cascaded operation_outputs) and ${transactions.rowCount} transaction records`)
}
