import { reply, deleteMsg, recvPrompt } from '@girae/common/dbos/messaging'
import { error } from '@girae/common/logger'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'

interface Prompt { content: string; photoUrl?: string; yes?: string; no?: string; danger?: boolean }

// a yes/no question only the author can answer. Its message stays, for the caller to edit into the result. Only meaningful inside a workflow.
export async function askAuthor(ctx: IncomingCommand, eventName: string, { content, photoUrl, yes, no, danger }: Prompt): Promise<{ yes: boolean; messageId?: string }> {
  const { t } = repliesIn(ctx.locale)
  const sentId = await reply(ctx, {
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
  return { yes: !!selection?.value, messageId: selection?.messageId ?? sentId }
}

// the same question, deleted once it's answered or expires. on discord it is the command's own reply, where the result goes after a yes
export async function confirmByAuthor(ctx: IncomingCommand, eventName: string, prompt: Prompt): Promise<boolean> {
  const { yes, messageId } = await askAuthor(ctx, eventName, prompt)
  if (messageId && !(yes && ctx.message.platform === 'discord')) await deleteMsg(ctx, messageId)
  return yes
}

// an unexpected failure mid-transfer: the db error text can carry SQL and parameters, so it is logged and the chat gets a generic line.
export async function reportTransferFailure(ctx: IncomingCommand, scope: string, e: unknown) {
  error(scope, `transfer failed unexpectedly: ${e instanceof Error ? e.message : String(e)}`)
  await reply(ctx, repliesIn(ctx.locale).t.common.nothingMoved)
}
