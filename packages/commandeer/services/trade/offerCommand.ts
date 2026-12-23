import { reply } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { replyUsage } from '../commandText'
import { resolveIdQuantities } from '../commandArguments'
import { copies } from '../labels'
import type { Trade } from './negotiation'

// the body of /add, /remove, /adddisco and /removedisco
export async function changeOffer(ctx: IncomingCommand, trade: Trade, action: 'add' | 'remove', info: { name: string; usage?: string }): Promise<void> {
  const { kind } = trade
  const { author, platform } = ctx.message
  const say = repliesIn(ctx.locale)
  const texts = say.t.trade.change
  const raw = ctx.args.join(' ').trim()
  if (!raw) {
    await replyUsage(ctx, info)
    return
  }
  if (!(await trade.getActiveSide(author.id))) {
    await reply(ctx, say.t.trade[kind.what].notTrading)
    return
  }

  const picked = await resolveIdQuantities(raw, kind.resolve, ctx.locale)
  if (!picked.ok) {
    if (picked.message) await reply(ctx, picked.message)
    else await replyUsage(ctx, info)
    return
  }

  const items = new Map((await kind.byIds([...picked.quantities.keys()])).map(i => [i.id, i]))
  const done: string[] = []
  const failed: string[] = []
  for (const [id, count] of picked.quantities) {
    const item = items.get(id)
    if (!item) {
      failed.push(fill(texts.notFound, { id }))
      continue
    }
    const { ok, message } = await trade.modifyOffer(author.id, platform, id, action, say, count)
    if (picked.quantities.size === 1 && count === 1) {
      await reply(ctx, { content: message, photoUrl: item.imageUrl ?? undefined })
      return
    }
    if (ok) done.push(`${item.label}${copies(count)}`)
    else failed.push(`${item.label}: ${message}`)
  }

  const parts: string[] = []
  if (done.length > 0) parts.push(`${action === 'add' ? texts.added : texts.removed}\n${done.join('\n')}`)
  if (failed.length > 0) parts.push(`${action === 'add' ? texts.notAdded : texts.notRemoved}\n${failed.join('\n')}`)
  await reply(ctx, parts.join('\n\n'))
}
