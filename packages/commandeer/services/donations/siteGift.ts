import { AuditDB } from '@girae/database/audit'
import { BlocksDB } from '@girae/database/blocks'
import { MIN_PIX_COINS } from '@girae/database/constants'
import { NotificationsDB, type Notice } from '@girae/database/notifications'
import { MessagesDB } from '@girae/database/reports'
import type { Gift } from '@girae/database/schemas/reports'
import { UsersDB } from '@girae/database/users'
import type { Platform } from '@girae/common/commands/types'
import { error } from '@girae/common/logger'
import { SITE_JOB_MAX_AGE_MS, type GiftAnswer, type SiteAsk } from '@girae/common/queue/site'
import type { Replies } from '@girae/common/replies'
import { capLines } from '@girae/common/utilities/capLines'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { fill } from '@girae/i18n'
import { copies } from '../labels'
import { dmUser, hookTarget } from '../users/dm'
import { cardDonation, describeAmount } from './donate'

// what /pix and /doar do, asked for on the site, where a message can go with it

type Person = { id: number; displayName: string }

async function nameOn(platform: Platform, { id, displayName }: Person): Promise<string> {
  const platformId = await UsersDB.getPlatformIdForUser(id, platform)
  return platformId ? mention(platform, platformId, displayName) : `**${escapeMarkdown(displayName)}**`
}

async function told(say: Replies, platform: Platform, from: Person, gift: Gift, text: string | undefined): Promise<string> {
  const user = await nameOn(platform, from)
  const message = text && `💬 _${escapeMarkdown(text)}_`
  if ('coins' in gift) return [fill(say.t.pix.received, { name: user, coins: say.num(gift.coins) }), message].filter(Boolean).join('\n\n')
  const offer = new Map(gift.cards)
  const items = new Map((await cardDonation.byIds([...offer.keys()])).map(i => [i.id, i.label]))
  const list = capLines(gift.cards.map(([id, count]) => `${items.get(id) ?? `\`${id}\``}${copies(count)}`), undefined, say.locale)
  return [fill(say.t.donate.received, { user, amount: describeAmount(say, cardDonation, offer) }), list, message].filter(Boolean).join('\n\n')
}

export async function giftFromSite({ userId, toUserId, gift, text }: Extract<SiteAsk, { do: 'gift' }>, askedAt: number): Promise<GiftAnswer> {
  // the page gave up, and they may have tried again
  if (Date.now() - askedAt > SITE_JOB_MAX_AGE_MS) throw new Error('too late')
  const [from, to] = [await UsersDB.getUserById(userId), await UsersDB.getUserById(toUserId)]
  if (!from || from.isBanned || !to || to.isBanned || to.privacyMode || from.id === to.id || await BlocksDB.areBlocked(from.id, to.id)) return 'unreachable'

  let announce = async () => {}
  if ('coins' in gift) {
    if (gift.coins < MIN_PIX_COINS || !(await UsersDB.transferCoins(from.id, to.id, gift.coins))) return 'lacking'
    await AuditDB.log(from.id, 'coins.pix', { recipientUserId: to.id, amount: gift.coins })
  } else {
    const offer = new Map(gift.cards)
    const { id: platformId, platform } = await hookTarget(to.id)
    try {
      announce = await cardDonation.give({ id: from.id, name: from.displayName }, offer, { id: to.id, name: to.displayName, platformId }, platform)
    } catch (e) {
      if (cardDonation.insufficientUserId(e) !== undefined) return 'lacking'
      throw e
    }
    await cardDonation.log(from.id, 'doar', { recipientUserId: to.id }, offer)
  }

  const messageId = text ? await MessagesDB.save(from.id, to.id, text, gift) : null
  const written = messageId === null ? {} : { messageId }
  const notice: Notice = 'coins' in gift
    ? { kind: 'pix', by: from.id, coins: gift.coins, ...written }
    : { kind: 'donation', by: from.id, count: gift.cards.reduce((sum, [, count]) => sum + count, 0), cardId: gift.cards[0]![0], ...written }
  await NotificationsDB.add(to.id, notice)
  // not awaited: the page shouldn't wait for a chat
  void dmUser(to.id, 'saved', (say, platform) => told(say, platform, from, gift, messageId === null ? undefined : text)).then(announce)
    .catch(e => error('commandeer', `gift from ${from.id} to ${to.id} arrived, but its message didn't: ${e}`))
  return text && messageId === null ? 'quiet' : 'sent'
}

export async function thankFromSite({ userId, noticeId }: Extract<SiteAsk, { do: 'thank' }>, askedAt: number): Promise<boolean> {
  if (Date.now() - askedAt > SITE_JOB_MAX_AGE_MS) return false
  const me = await UsersDB.getUserById(userId)
  const notice = (await NotificationsDB.get(userId, noticeId))?.notice
  if (!me || !notice || !('by' in notice) || await BlocksDB.areBlocked(userId, notice.by)) return false
  const by = await NotificationsDB.thank(userId, noticeId)
  if (by === undefined) return false
  void dmUser(by, { kind: 'thanks', by: userId }, async (say, platform) => fill(say.t.pix.thanks, { name: await nameOn(platform, me) }))
    .catch(e => error('commandeer', `thanks from ${userId} to ${by} didn't arrive: ${e}`))
  return true
}
