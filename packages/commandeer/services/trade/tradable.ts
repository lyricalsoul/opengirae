import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { repliesIn, type Replies } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { capLines } from '@girae/common/utilities/capLines'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { replyUsage } from '../commandText'
import { MAX_IDS, tooManyIds } from '../commandArguments'
import { type ItemKind } from '../items'
import { cardLabel } from '../labels'

export const tradableTexts = ({ t }: Replies, tradable: boolean) => t.tradable[tradable ? 'on' : 'off']

// the body of /troco, /naotroco, /trocodisco and /naotrocodisco
export async function markTradable(ctx: IncomingCommand, kind: ItemKind, info: { name: string; usage?: string }, userId: number, raw: string, tradable: boolean) {
  const say = repliesIn(ctx.locale)
  const texts = tradableTexts(say, tradable)
  const tokens = raw.split(/\s+/).filter(Boolean)

  let ids: number[]
  if (tokens.length === 1 || !tokens.every(t => /^\d+$/.test(t))) {
    const outcome = await kind.resolve(raw, ctx.locale)
    if (!outcome.ok) {
      if (outcome.message) await reply(ctx, outcome.message)
      else await replyUsage(ctx, info)
      return
    }
    ids = [(outcome.value as { id: number }).id]
  } else {
    if (tokens.length > MAX_IDS) {
      await reply(ctx, tooManyIds(ctx.locale))
      return
    }
    ids = [...new Set(tokens.map(t => parseInt(t, 10)))]
  }

  const owned = await kind.owned(userId, ids)
  const items = await kind.byIds(ids.filter(id => owned.has(id)))
  if (items.length === 0) {
    await reply(ctx, say.t.tradable.missing[kind.what])
    return
  }
  for (const { id } of items) await kind.setTradable(userId, id, tradable)

  if (ids.length === 1) {
    await reply(ctx, fill(texts.one, { name: escapeMarkdown(items[0]!.name) }))
    return
  }
  const byId = new Map(items.map(i => [i.id, i.label]))
  const skipped = ids.filter(id => !byId.has(id))
  const list = `${texts.many}\n${ids.flatMap(id => byId.get(id) ?? []).join('\n')}`
  await reply(ctx, skipped.length > 0 ? `${list}\n\n${fill(say.t.common.skipped, { ids: skipped.map(id => `\`${id}\``).join(', ') })}` : list)
}

// the body of /trococat and /naotrococat
export async function markCollectionTradable(ctx: IncomingCommand, subcategory: { id: number; name: string }, tradable: boolean) {
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return
  const say = repliesIn(ctx.locale)
  const name = escapeMarkdown(subcategory.name)

  const cards = await CardsDB.getCardsByIds(await CardsDB.setSubcategoryCardsTradable(user.id, subcategory.id, tradable))
  if (cards.length === 0) {
    await reply(ctx, fill(say.t.tradable.missing.collection, { name }))
    return
  }
  await reply(ctx, `${fill(tradableTexts(say, tradable).collection, { name, count: cards.length })}\n${capLines(cards.map(cardLabel), undefined, ctx.locale)}`)
}
