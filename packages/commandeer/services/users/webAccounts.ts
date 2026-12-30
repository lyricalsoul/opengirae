import { maybeStep } from '@girae/common/dbos/maybeStep'
import { mailConfigured, sendMail } from '@girae/common/mail'
import { decisionMail } from '@girae/common/webAccountMail'
import { WebAccountsDB, type WebAccountStatus } from '@girae/database/webAccounts'

// takes and gives only what may stay in DBOS's tables: the address is read and used in here.
// undefined: it didn't go and the next minute tries again
const deliver = maybeStep('webAccount.tell', async (id: string): Promise<WebAccountStatus | undefined> => {
  const account = await WebAccountsDB.find(id)
  if (!account || account.status === 'pending') return undefined
  const { email, language, status } = account
  const card = status === 'approved' && account.firstCardId ? await WebAccountsDB.cardToShow(account.firstCardId) : undefined
  const result = await sendMail(decisionMail({ email, language, status, card }), `web-account:${id}:${status}:${account.decidedAt!.getTime()}`)
  return result === 'failed' ? undefined : status
})

// staff decides on the website, which doesn't wait for the mail service. same shape as the auction outboxes
export async function sendWebDecisions(limit = 20): Promise<void> {
  if (!mailConfigured()) return
  for (const id of await WebAccountsDB.unsentDecisions(limit)) {
    const told = await deliver(id)
    if (told) await WebAccountsDB.markEmailed(id, told)
  }
}
