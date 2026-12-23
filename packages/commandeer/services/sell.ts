import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { calculateCardDiscardReward } from '@girae/database/constants'
import { reply, recvPrompt } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { MAX_IDS, tooManyIds, parseIdQuantities, splitByOwned } from './commandArguments'
import { copies, type ItemKind } from './items'

// the body of /del and /venderdisco
export async function sellItems(ctx: IncomingCommand, kind: ItemKind, info: { name: string }, raw: string): Promise<void> {
  const { t, num, pick } = repliesIn(ctx.locale)
  const texts = kind.what === 'cards' ? t.discard : t.discard.disco
  const tokens = raw.split(/\s+/).filter(Boolean)
  if (tokens.length > MAX_IDS) {
    await reply(ctx, tooManyIds(ctx.locale))
    return
  }
  const requested = parseIdQuantities(tokens)
  if (!requested) {
    await reply(ctx, fill(texts.invalidId, { id: escapeMarkdown(tokens.find(token => !parseIdQuantities([token]))!) }))
    return
  }

  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return

  const { enough } = splitByOwned(requested, await kind.owned(user.id, [...requested.keys()]))
  const ids = [...enough].flatMap(([id, count]) => Array<number>(count).fill(id))
  if (ids.length === 0) {
    await reply(ctx, texts.notEnough)
    return
  }

  const [items, inflation] = await Promise.all([kind.byIds([...enough.keys()]), EconomyDB.getIncomeInflationRate()])
  const coins = items.reduce((sum, i) => sum + calculateCardDiscardReward(i.rarityName, enough.get(i.id)!, inflation), 0)
  const eventName = `${info.name}:confirm`
  const messageId = await reply(ctx, {
    content: `${fill(pick(texts.ask, ids.length), { count: ids.length })}\n\n${items.map(i => `${i.label}${copies(enough.get(i.id)!)}`).join('\n')}\n\n${fill(t.discard.reward, { coins: num(coins) })}`,
    eventName,
    restricted: 'author',
    options: [{ title: t.common.confirm, data: true }, { title: t.common.cancel, data: false }],
  })

  const selection = await recvPrompt<{ value: boolean, messageId?: string }>(eventName)
  const editMessageId = selection?.messageId ?? messageId
  if (!selection?.value) {
    if (editMessageId) await reply(ctx, { content: texts.cancelled, editMessageId })
    return
  }

  const result = await kind.sell(user.id, ids)
  await reply(ctx, {
    content: result.ok
      ? fill(pick(texts.done, ids.length), { count: ids.length, coins: num(result.totalCoinsAwarded) })
      : fill(texts.changed, { id: result.id }),
    editMessageId,
  })
}
