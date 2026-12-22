import { rawClient } from '@girae/common/queue'
import { acquireWorkflowLock, releaseWorkflowLock, WORKFLOW_LOCK_TTL_SECONDS } from '../workflowLock'
import type { ButtonSpec } from '@girae/common/dbos/messaging'
import { maybeStep } from '@girae/common/dbos/maybeStep'

export interface GirarActiveStep {
  content: string
  photoUrl?: string
  buttons: ButtonSpec[][]
}

export interface GirarActiveState {
  workflowID: string
  kind: 'interactive' | 'batch'
  step?: GirarActiveStep
}

// scoped per (authorId, chatId) - a user id is global, so this must not hijack across chats
const claimKey = (authorId: string, chatId: string) => `girar:active:${authorId}:${chatId}`

// Wrapped as DBOS steps so a workflow replay reuses the recorded result
export const claimGirar = maybeStep('claimGirar', async (authorId: string, chatId: string, initial: GirarActiveState): Promise<boolean> => {
  return acquireWorkflowLock(claimKey(authorId, chatId), initial)
})

export const getGirarActive = maybeStep('getGirarActive', async (authorId: string, chatId: string): Promise<GirarActiveState | null> => {
  const raw = await rawClient.get(claimKey(authorId, chatId))
  return raw ? (JSON.parse(raw) as GirarActiveState) : null
})

export const updateGirarStep = maybeStep('updateGirarStep', async (authorId: string, chatId: string, workflowID: string, step: GirarActiveStep): Promise<void> => {
  const state: GirarActiveState = { workflowID, kind: 'interactive', step }
  await rawClient.set(claimKey(authorId, chatId), JSON.stringify(state), { EX: WORKFLOW_LOCK_TTL_SECONDS })
})

export const releaseGirar = maybeStep('releaseGirar', async (authorId: string, chatId: string, workflowID: string): Promise<void> => {
  await releaseWorkflowLock(claimKey(authorId, chatId), workflowID)
})
