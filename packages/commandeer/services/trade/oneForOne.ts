import { reply, deleteMsg, awaitMultiPartyChoice } from '@girae/common/dbos/messaging'
import { TRADE_TIMEOUT_SECONDS } from '@girae/database/constants'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { reportTransferFailure } from '../prompts'
import { renderTradeImage, resolveTraders, type Trade } from './negotiation'

// the body of /strade and /stradedisco: one item for another, settled by one click of the target
export async function tradeOneForOne(ctx: IncomingCommand, { kind }: Trade, info: { name: string }, targetTelegramId: string, mineId: number, theirsId: number): Promise<void> {
  const say = repliesIn(ctx.locale)
  const { t } = say
  const texts = t.trade.offer
  const parties = await resolveTraders(ctx, targetTelegramId, kind.what)
  if (!parties) return
  const { proposer, target } = parties
  const user = (p: typeof proposer) => mention(ctx.message.platform, p.telegramId, p.name)
  const both = { proposer: user(proposer), target: user(target) }

  const items = await kind.byIds([mineId, theirsId])
  const mine = items.find(i => i.id === mineId)
  const theirs = items.find(i => i.id === theirsId)
  if (!mine || !theirs) {
    await reply(ctx, t.common.error)
    return
  }

  for (const [party, item] of [[proposer, mine], [target, theirs]] as const) {
    const name = escapeMarkdown(item.name)
    if (!(await kind.owned(party.userId, [item.id])).has(item.id)) {
      await reply(ctx, party === proposer ? fill(texts.youLack, { name }) : fill(texts.theyLack, { user: both.target, name }))
      return
    }
    if (await kind.isLocked(party.userId, item.id)) {
      await reply(ctx, party === proposer ? fill(texts.yoursLocked, { name, id: item.id }) : fill(texts.theirsLocked, { user: both.target, name }))
      return
    }
  }

  const photoUrl = await renderTradeImage(info.name, kind.what, parties, { proposer: mine.imageUrl ? [mine.imageUrl] : [], target: theirs.imageUrl ? [theirs.imageUrl] : [] })
  const line = (text: typeof t.trade.offers | typeof t.trade.got, party: typeof proposer, item: typeof mine) =>
    `${kind.emoji} ${fill(text, { name: escapeMarkdown(party.name) })}\n\n${item.label}`

  const answer = await awaitMultiPartyChoice<'confirm' | 'cancel'>(
    ctx,
    `${info.name}:confirm`,
    {
      content: [fill(t.trade.title, both), line(t.trade.offers, proposer, mine), line(t.trade.offers, target, theirs), fill(texts.help, { target: both.target })].join('\n\n'),
      photoUrl,
    },
    [{ title: t.common.confirm, data: 'confirm', color: 'success' }, { title: t.common.cancel, data: 'cancel', color: 'danger' }],
    [proposer.telegramId, target.telegramId],
    (c) => c.data === 'cancel' || c.clickerUserId === target.telegramId,
    TRADE_TIMEOUT_SECONDS,
  )
  if (!answer) {
    await reply(ctx, t.trade.timedOut)
    return
  }
  if (answer.data === 'cancel') {
    if (answer.messageId) await deleteMsg(ctx, answer.messageId)
    await reply(ctx, fill(texts.calledOff, both))
    return
  }

  let result: Awaited<ReturnType<typeof kind.execute>>
  try {
    result = await kind.execute(proposer, [{ id: mine.id, count: 1 }], target, [{ id: theirs.id, count: 1 }], ctx, say)
  } catch (e) {
    if (answer.messageId) await deleteMsg(ctx, answer.messageId)
    const lackingUserId = kind.insufficientUserId(e)
    if (lackingUserId === undefined) await reportTransferFailure(ctx, info.name, e)
    else await reply(ctx, fill(t.trade[kind.what].insufficient, { name: escapeMarkdown((lackingUserId === proposer.userId ? proposer : target).name) }))
    return
  }

  await reply(ctx, {
    content: [texts.done, line(t.trade.got, proposer, theirs), line(t.trade.got, target, mine), result.completionLines.join('\n')].filter(Boolean).join('\n\n'),
    photoUrl,
    editMessageId: answer.messageId,
    captionOnly: true,
  })
  await result.announce?.()
}
