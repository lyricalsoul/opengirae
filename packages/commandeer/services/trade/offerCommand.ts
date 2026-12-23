import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { resolveIdQuantities } from '../commandArguments'
import type { Trade } from './negotiation'

const VERB = { add: 'adicionar', remove: 'remover' }
const DONE = { add: 'Na troca', remove: 'Fora da troca' }

// the body of /add, /remove, /adddisco and /removedisco
export async function changeOffer(ctx: IncomingCommand, trade: Trade, action: 'add' | 'remove', usage: string): Promise<void> {
  const { kind } = trade
  const { author, platform } = ctx.message
  const raw = ctx.args.join(' ').trim()
  if (!raw) {
    await reply(ctx, `Uso: \`${usage}\``)
    return
  }
  if (!(await trade.getActiveSide(author.id))) {
    await reply(ctx, kind.text.notTrading)
    return
  }

  const picked = await resolveIdQuantities(raw, kind.resolve)
  if (!picked.ok) {
    await reply(ctx, picked.message ?? `Uso: \`${usage}\``)
    return
  }

  const done: string[] = []
  const failed: string[] = []
  for (const [id, count] of picked.quantities) {
    const item = await kind.getItem(id)
    if (!item) {
      failed.push(`\`${id}\`: não encontrei esse ID.`)
      continue
    }
    const { ok, message } = await trade.modifyOffer(author.id, platform, id, action, count)
    if (picked.quantities.size === 1 && count === 1) {
      await reply(ctx, { content: message, photoUrl: item.imageUrl ?? undefined })
      return
    }
    if (ok) done.push(`${item.label}${count > 1 ? ` (\`${count}x\`)` : ''}`)
    else failed.push(`${item.label}: ${message}`)
  }

  const parts: string[] = []
  if (done.length > 0) parts.push(`✅ **${DONE[action]}:**\n${done.join('\n')}`)
  if (failed.length > 0) parts.push(`❌ **Não foi possível ${VERB[action]}:**\n${failed.join('\n')}`)
  await reply(ctx, parts.join('\n\n'))
}
