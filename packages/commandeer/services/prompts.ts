import { reply, deleteMsg, recvPrompt } from '@girae/common/dbos/messaging'
import { error } from '@girae/common/logger'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'

interface Prompt { content: string; photoUrl?: string; yes?: string; no?: string; danger?: boolean }

// ✅/❌ prompt restricted to the author; the prompt message is deleted once answered. Only meaningful inside a workflow.
export async function confirmByAuthor(ctx: IncomingCommand, eventName: string, { content, photoUrl, yes, no, danger }: Prompt): Promise<boolean> {
  const { t } = repliesIn(ctx.locale)
  await reply(ctx, {
    content,
    photoUrl,
    eventName,
    restricted: 'author',
    options: [
      { title: yes ?? t.common.confirm, data: true, color: danger ? 'danger' : 'success' },
      { title: no ?? t.common.cancel, data: false, color: danger ? undefined : 'danger' },
    ],
  })
  const selection = await recvPrompt<{ value: boolean, messageId?: string }>(eventName)
  if (selection?.messageId) await deleteMsg(ctx, selection.messageId)
  return !!selection?.value
}

// an unexpected failure mid-transfer: the db error text can carry SQL and parameters, so it is logged and the chat gets a generic line.
export async function reportTransferFailure(ctx: IncomingCommand, scope: string, e: unknown) {
  error(scope, `transfer failed unexpectedly: ${e instanceof Error ? e.message : String(e)}`)
  await reply(ctx, repliesIn(ctx.locale).t.common.nothingMoved)
}
