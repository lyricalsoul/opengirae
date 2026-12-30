import { DBOS } from '@dbos-inc/dbos-sdk'
import { NotificationsDB } from '@girae/database/notifications'
import type { ConnectAnswer } from '@girae/common/queue/site'

export const CONFIRM_EVENT = 'conectar:confirm'
export const ANSWERED_EVENT = 'answered'
const ANSWER_WAIT_SECONDS = 10

// the buttons of /conectar, on the site. the notice belongs to whoever was asked, so nobody can answer for someone else
export async function answerConnect({ userId, noticeId, accept }: { userId: number; noticeId: number; accept: boolean }): Promise<ConnectAnswer | undefined> {
  const notice = (await NotificationsDB.get(userId, noticeId))?.notice
  if (notice?.kind !== 'connectAsk' || notice.closed) return 'gone'
  const { workflowId } = notice
  // the workflow reads one message, so a second click gets the answer to the first
  if ((await DBOS.getWorkflowStatus(workflowId))?.status !== 'PENDING') {
    // a deploy cancels the ones that were waiting, and nothing else would close the question
    await NotificationsDB.closeQuestion(noticeId)
    return 'gone'
  }
  await DBOS.send(workflowId, { value: accept }, CONFIRM_EVENT)
  return await DBOS.getEvent<ConnectAnswer>(workflowId, ANSWERED_EVENT, ANSWER_WAIT_SECONDS) ?? undefined
}
