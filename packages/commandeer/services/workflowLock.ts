import { DBOS } from '@dbos-inc/dbos-sdk'
import { rawClient } from '@girae/common/queue'

export const WORKFLOW_LOCK_TTL_SECONDS = 60 * 60

const FINISHED = new Set(['SUCCESS', 'ERROR', 'CANCELLED', 'MAX_RECOVERY_ATTEMPTS_EXCEEDED'])

const isFinished = async (workflowID: string) =>
  DBOS.isInitialized() && FINISHED.has((await DBOS.getWorkflowStatus(workflowID))?.status ?? '')

// a lock whose value names the workflow holding it. If that workflow is over (a deploy cancelled it, it crashed), the lock is taken over instead of blocking the user until the ttl.
export async function acquireWorkflowLock(key: string, value: { workflowID: string }, seconds = WORKFLOW_LOCK_TTL_SECONDS): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await rawClient.set(key, JSON.stringify(value), { NX: true, EX: seconds }) === 'OK') return true

    const held = await rawClient.get(key)
    if (!held) continue
    const holder: string = JSON.parse(held).workflowID
    // crashed after the SET but before the step was recorded: the replay finds its own lock
    if (holder === value.workflowID) return true
    if (!(await isFinished(holder))) return false
    await releaseWorkflowLock(key, holder)
  }
  return false
}

// only deletes the lock if this workflow still holds it, so a flow that was cleared can't drop the lock of the one that replaced it.
export async function releaseWorkflowLock(key: string, workflowID: string): Promise<void> {
  const held = await rawClient.get(key)
  if (!held || JSON.parse(held).workflowID !== workflowID) return
  await rawClient.eval(`if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`, { keys: [key], arguments: [held] })
}
