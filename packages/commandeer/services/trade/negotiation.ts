import { DBOS } from '@dbos-inc/dbos-sdk'
import { UsersDB } from '@girae/database/users'
import { BlocksDB } from '@girae/database/blocks'
import { DEFAULT_AVATAR_URL, MAX_ITEMS_PER_TRADE_SIDE, TRADE_TIMEOUT_SECONDS } from '@girae/database/constants'
import { rawClient } from '@girae/common/queue'
import { reply, deleteMsg, awaitMultiPartyChoice, type ButtonSpec } from '@girae/common/dbos/messaging'
import { maybeStep } from '@girae/common/dbos/maybeStep'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { generateTradeImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { error } from '@girae/common/logger'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { getBotUsername } from '../botInfo'
import { type Item, type ItemKind } from '../items'
import { copies } from '../labels'
import { reportTransferFailure } from '../prompts'
import { sideCtx } from '../syntheticCtx'
import { acquireWorkflowLock, releaseWorkflowLock, WORKFLOW_LOCK_TTL_SECONDS } from '../workflowLock'

const FALLBACK_TRADE_IMAGE = 'https://placehold.co/1200x630/png'
const SAVE_IF_UNCHANGED = `if redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end redis.call('set', KEYS[1], ARGV[2], 'EX', ARGV[3]) return 1`

type Side = 'proposer' | 'target'
type Offer = Record<number, number>
const SIDES: Side[] = ['proposer', 'target']

interface TradeState {
  proposerTelegramId: string
  targetTelegramId: string
  offers: Record<Side, Offer>
  ready: Record<Side, boolean>
  dmChat: Partial<Record<Side, string>>
  dmMessageId: Partial<Record<Side, string>>
}

interface NegotiationEvent {
  type: 'dmOpened' | 'stateChanged'
  clickerUserId: string
  chatId?: string
}

export interface OfferItem { id: number; count: number }
export interface TradeParty { userId: number; telegramId: string; name: string; avatarUrl: string | null }

export interface TradeKind extends ItemKind {
  // namespaces every redis key and event, and doubles as the /start payload
  prefix: string
  readyHandler: string
  // true for an item its owner has but didn't put up for trade, where that is enforced
  isLocked: (userId: number, itemId: number) => Promise<boolean>
  // moves the items atomically. Throws an error for which insufficientUserId returns the user who no longer has theirs.
  execute: (proposer: TradeParty, proposerOffer: OfferItem[], target: TradeParty, targetOffer: OfferItem[], ctx: IncomingCommand, say: Replies) =>
    Promise<{ completionLines: string[]; announce?: () => Promise<void> }>
}

const emptyState = (proposerTelegramId: string, targetTelegramId: string): TradeState => ({
  proposerTelegramId,
  targetTelegramId,
  offers: { proposer: {}, target: {} },
  ready: { proposer: false, target: false },
  dmChat: {},
  dmMessageId: {},
})

// who trades with whom, for /trade and /strade. null = already replied, stop.
export async function resolveTraders(ctx: IncomingCommand, targetTelegramId: string, what: TradeKind['what']) {
  const { t } = repliesIn(ctx.locale)
  const { platform, author } = ctx.message
  if (targetTelegramId === author.id) {
    await reply(ctx, t.trade[what].self)
    return null
  }
  const proposerUser = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!proposerUser) return null
  const targetUser = await UsersDB.getUserByPlatformAccount(platform, targetTelegramId)
  if (!targetUser || proposerUser.isBanned || targetUser.isBanned) {
    await reply(ctx, targetUser || proposerUser.isBanned ? t.trade.banned : t.common.targetNeverUsed)
    return null
  }
  if (await BlocksDB.areBlocked(proposerUser.id, targetUser.id)) {
    await reply(ctx, t.common.unreachable)
    return null
  }
  const parties: Record<Side, TradeParty> = {
    proposer: { userId: proposerUser.id, telegramId: author.id, name: proposerUser.displayName, avatarUrl: proposerUser.avatarUrl },
    target: { userId: targetUser.id, telegramId: targetTelegramId, name: targetUser.displayName, avatarUrl: targetUser.avatarUrl },
  }
  return parties
}

export async function renderTradeImage(scope: string, what: ItemKind['what'], parties: Record<Side, TradeParty>, images: Record<Side, string[]>): Promise<string> {
  const side = ({ avatarUrl, name }: TradeParty, cards: string[]) => ({ avatarURL: avatarUrl || DEFAULT_AVATAR_URL, name, cards })
  const image = await generateTradeImage({ user1: side(parties.proposer, images.proposer), user2: side(parties.target, images.target), square: what === 'disco' })
    .catch((e) => { error(scope, `generateTradeImage failed: ${e}`); return null })
  return image?.url ?? FALLBACK_TRADE_IMAGE
}

function groupMessageLink({ message: { platform, chat: { id: chatId, guildId } } }: IncomingCommand, messageId: string): string {
  if (platform === 'discord') return `https://discord.com/channels/${guildId ?? '@me'}/${chatId}/${messageId}`
  const idNum = Number(chatId)
  if (isNaN(idNum)) return `https://t.me/${chatId.replace('@', '')}/${messageId}`
  const stripped = chatId.startsWith('-100') ? chatId.slice(4) : chatId.replace('-', '')
  return `https://t.me/c/${stripped}/${messageId}`
}

// the whole two-sided negotiation (invite, DMs, offers, finalize), shared by /trade and /tradedisco. Each kind has its own key prefix, so one user can be in one of each at once.
export function createTrade(kind: TradeKind) {
  const { prefix, what } = kind
  const INVITE_EVENT = `${prefix}:invite`
  const FINALIZE_EVENT = `${prefix}:finalize`
  const NEGOTIATION_TOPIC = `${prefix}:negotiation`

  const lockKey = (telegramId: string) => `${prefix}:lock:${telegramId}`
  const stateKey = (workflowID: string) => `${prefix}:state:${workflowID}`

  // steps, because the workflow calls these too: a replay must see the results it saw the first time
  const tryAcquireLock = maybeStep(`${prefix}.lock`, (telegramId: string, value: { workflowID: string; partnerId: string }) =>
    acquireWorkflowLock(lockKey(telegramId), value))

  const releaseLock = maybeStep(`${prefix}.unlock`, (telegramId: string, workflowID: string) =>
    releaseWorkflowLock(lockKey(telegramId), workflowID))

  const loadState = maybeStep(`${prefix}.loadState`, async (workflowID: string): Promise<TradeState | null> => {
    const raw = await rawClient.get(stateKey(workflowID))
    return raw ? JSON.parse(raw) : null
  })

  const saveState = (workflowID: string, state: TradeState) =>
    rawClient.set(stateKey(workflowID), JSON.stringify(state), { EX: WORKFLOW_LOCK_TTL_SECONDS })

  const openState = maybeStep(`${prefix}.openState`, async (workflowID: string, proposerId: string, targetId: string) => {
    await saveState(workflowID, emptyState(proposerId, targetId))
  })

  const deleteState = maybeStep(`${prefix}.deleteState`, async (workflowID: string) => {
    await rawClient.del(stateKey(workflowID))
  })

  // every write goes through here: two clicks (or a click during a slow render) would otherwise overwrite each other. null = the trade is gone.
  // `change` runs again when someone else wrote first, on what they wrote
  async function updateState<T>(workflowID: string, change: (state: TradeState) => T): Promise<T | null> {
    const key = stateKey(workflowID)
    for (let attempt = 0; attempt < 60; attempt++) {
      const before = await rawClient.get(key)
      if (!before) return null
      const state: TradeState = JSON.parse(before)
      const result = change(state)
      const saved = await rawClient.eval(SAVE_IF_UNCHANGED, { keys: [key], arguments: [before, JSON.stringify(state), String(WORKFLOW_LOCK_TTL_SECONDS)] })
      if (saved) return result
      await Bun.sleep(Math.random() * 20)
    }
    throw new Error(`${prefix}: could not save the state`)
  }

  const setDmChat = maybeStep(`${prefix}.setDmChat`, async (workflowID: string, side: Side, chatId: string) => {
    await updateState(workflowID, s => { s.dmChat[side] = chatId })
  })
  const setDmMessage = maybeStep(`${prefix}.setDmMessage`, async (workflowID: string, side: Side, messageId: string) => {
    await updateState(workflowID, s => { s.dmMessageId[side] = messageId })
  })

  const notify = (workflowID: string, event: NegotiationEvent) => DBOS.send<NegotiationEvent>(workflowID, event, NEGOTIATION_TOPIC)

  async function getHeldLock(telegramId: string): Promise<{ workflowID: string; partnerId: string } | null> {
    const raw = await rawClient.get(lockKey(telegramId))
    return raw ? JSON.parse(raw) : null
  }

  async function getActiveSide(telegramId: string): Promise<{ workflowID: string; state: TradeState; side: Side } | null> {
    const lock = await getHeldLock(telegramId)
    if (!lock) return null
    const state = await loadState(lock.workflowID)
    if (!state) return null
    return { workflowID: lock.workflowID, state, side: telegramId === state.targetTelegramId ? 'target' : 'proposer' }
  }

  async function modifyOffer(telegramId: string, platform: Platform, itemId: number, action: 'add' | 'remove', { t }: Replies, count = 1): Promise<{ ok: boolean; message: string }> {
    const text = t.trade[what]
    const refuse = (message: string) => ({ ok: false, message })
    const active = await getActiveSide(telegramId)
    if (!active) return refuse(text.notTrading)
    const { workflowID, side } = active

    let refusal: string | undefined | null
    if (action === 'add') {
      const user = await UsersDB.getUserByPlatformAccount(platform, telegramId)
      if (!user) return refuse(t.common.error)
      const available = (await kind.owned(user.id, [itemId])).get(itemId)
      if (!available) return refuse(text.missing)
      if (await kind.isLocked(user.id, itemId)) return refuse(t.trade.locked)
      const [item] = await kind.byIds([itemId])

      refusal = await updateState(workflowID, ({ offers }) => {
        const offer = offers[side]
        const alreadyInOffer = offer[itemId] ?? 0
        if (alreadyInOffer >= available) return fill(t.trade.allCopiesIn, { name: escapeMarkdown(item?.name ?? String(itemId)) })
        if (Object.values(offer).reduce((a, b) => a + b, 0) + count > MAX_ITEMS_PER_TRADE_SIDE) return fill(text.max, { max: MAX_ITEMS_PER_TRADE_SIDE })
        if (alreadyInOffer + count > available) return fill(t.trade.onlyHave, { count: available })
        offer[itemId] = alreadyInOffer + count
      })
    } else {
      refusal = await updateState(workflowID, ({ offers }) => {
        const offer = offers[side]
        const inOffer = offer[itemId]
        if (!inOffer) return text.notInOffer
        if (inOffer <= count) delete offer[itemId]
        else offer[itemId] = inOffer - count
      })
    }

    if (refusal === null) return refuse(text.notTrading)
    if (refusal) return refuse(refusal)
    await notify(workflowID, { type: 'stateChanged', clickerUserId: telegramId })
    return { ok: true, message: action === 'add' ? text.added : text.removed }
  }

  // `arg` is "add:<id>" or "remove:<id>"
  async function handleItemButton(arg: string, telegramId: string, platform: Platform): Promise<string> {
    const say = await repliesFor(platform, telegramId)
    const [action, id] = arg.split(':')
    const itemId = parseInt(id ?? '', 10)
    if ((action !== 'add' && action !== 'remove') || isNaN(itemId)) return say.t.common.error
    return (await modifyOffer(telegramId, platform, itemId, action, say)).message
  }

  async function markReady(telegramId: string, platform: Platform): Promise<string> {
    const { t } = await repliesFor(platform, telegramId)
    const text = t.trade[what]
    const active = await getActiveSide(telegramId)
    if (!active) return text.notTrading
    const { workflowID, side } = active

    const refusal = await updateState(workflowID, state => {
      if (Object.keys(state.offers[side]).length === 0) return text.nothingOffered
      state.ready[side] = true
    })
    if (refusal === null) return text.notTrading
    if (refusal) return refusal
    await notify(workflowID, { type: 'stateChanged', clickerUserId: telegramId })
    return t.trade.waitOther
  }

  // /start <prefix>, the deep link that opens a side's DM. false = no such trade.
  async function openDm(telegramId: string, chatId: string): Promise<boolean> {
    const lock = await getHeldLock(telegramId)
    if (!lock) return false
    await notify(lock.workflowID, { type: 'dmOpened', clickerUserId: telegramId, chatId })
    return true
  }

  // /clear. false = nothing to cancel.
  async function cancel(telegramId: string): Promise<boolean> {
    const lock = await getHeldLock(telegramId)
    if (!lock) return false
    const { workflowID, partnerId } = lock
    await releaseWorkflowLock(lockKey(telegramId), workflowID)
    if (partnerId) await releaseWorkflowLock(lockKey(partnerId), workflowID)
    await rawClient.del(stateKey(workflowID))
    await rawClient.del(`workflow:${workflowID}`)
    try {
      await DBOS.send(workflowID, { value: 'decline', clickerUserId: telegramId }, INVITE_EVENT)
      await DBOS.send(workflowID, { value: 'cancel', clickerUserId: telegramId }, FINALIZE_EVENT)
      await notify(workflowID, { type: 'stateChanged', clickerUserId: telegramId })
    } catch (e) {
      error(prefix, `could not notify cancelled trade ${workflowID}: ${e}`)
    }
    return true
  }

  // one query per render for both sides, however many items they hold
  async function loadItems(offers: TradeState['offers']): Promise<Map<number, Item>> {
    const ids = SIDES.flatMap(side => Object.keys(offers[side]).map(Number))
    return new Map((await kind.byIds([...new Set(ids)])).map(i => [i.id, i]))
  }

  function formatOffer(offer: Offer, items: Map<number, Item>, { t }: Replies): string {
    const lines = Object.entries(offer).map(([id, count]) => `${items.get(Number(id))?.label ?? `\`${id}\`. *${t.trade[what].gone}*`}${copies(count)}`)
    return lines.join('\n') || t.trade[what].emptyOffer
  }

  const offerImages = (offer: Offer, items: Map<number, Item>) => Object.keys(offer).flatMap(id => items.get(Number(id))?.imageUrl ?? [])

  // the body of the command's workflow
  async function run(ctx: IncomingCommand, targetTelegramId: string): Promise<void> {
    const workflowID = ctx.workflowIDToBeAssigned
    const platform = ctx.message.platform as Platform
    const proposerTelegramId = ctx.message.author.id

    const parties = await resolveTraders(ctx, targetTelegramId, what)
    if (!parties) return

    // the group reads the language of who started the trade, and each DM that of its owner
    const say = repliesIn(ctx.locale)
    const { t } = say
    const text = t.trade[what]
    const sayTo: Record<Side, Replies> = { proposer: say, target: await repliesFor(platform, targetTelegramId) }

    const m = (side: Side) => mention(platform, parties[side].telegramId, parties[side].name)
    const sideOf = (telegramId: string): Side => telegramId === targetTelegramId ? 'target' : 'proposer'
    const both = { proposer: m('proposer'), target: m('target') }

    const renderImage = (offers: TradeState['offers'], items: Map<number, Item>) =>
      renderTradeImage(prefix, what, parties, { proposer: offerImages(offers.proposer, items), target: offerImages(offers.target, items) })

    const offersContent = (say: Replies, offers: TradeState['offers'], items: Map<number, Item>, finished = false) => [
      fill(finished ? say.t.trade.doneTitle : say.t.trade.title, both),
      ...SIDES.map(side => `${kind.emoji} ${fill(finished ? say.t.trade.offered : say.t.trade.offers, { name: escapeMarkdown(parties[side].name) })}\n\n${formatOffer(offers[side], items, say)}`),
    ].join('\n\n')

    if (!(await tryAcquireLock(proposerTelegramId, { workflowID, partnerId: targetTelegramId }))) {
      await reply(ctx, text.alreadyTrading)
      return
    }
    if (!(await tryAcquireLock(targetTelegramId, { workflowID, partnerId: proposerTelegramId }))) {
      await releaseLock(proposerTelegramId, workflowID)
      await reply(ctx, text.partnerTrading)
      return
    }

    try {
      const inviteImage = await renderImage({ proposer: {}, target: {} }, new Map())

      const invite = await awaitMultiPartyChoice<'accept' | 'decline'>(
        ctx,
        INVITE_EVENT,
        {
          content: fill(text.invite, both),
          photoUrl: inviteImage,
        },
        [{ title: t.trade.accept, data: 'accept', color: 'success' }, { title: t.trade.decline, data: 'decline', color: 'danger' }],
        [proposerTelegramId, targetTelegramId],
        (c) => c.data === 'decline' || c.clickerUserId === targetTelegramId,
        TRADE_TIMEOUT_SECONDS,
      )

      if (!invite) {
        await reply(ctx, t.trade.timedOut)
        return
      }
      if (invite.data === 'decline') {
        await reply(ctx, {
          content: invite.clickerUserId === targetTelegramId ? t.trade.declined : t.trade.calledOff,
          photoUrl: inviteImage,
          editMessageId: invite.messageId,
          captionOnly: true,
        })
        return
      }

      if (!invite.messageId) return // clicks always carry a messageId
      const groupMessageId = invite.messageId
      const startButton: ButtonSpec[] = [ctx.message.platform === 'discord'
        ? { text: t.trade.start, runCommand: { name: 'start', args: [prefix] }, color: 'success' }
        : { text: t.trade.start, url: `https://t.me/${await getBotUsername()}?start=${prefix}` }]

      // opened before the button is shown, or a fast click finds no trade
      await openState(workflowID, proposerTelegramId, targetTelegramId)
      await reply(ctx, {
        content: fill(t.trade.started, both),
        photoUrl: inviteImage,
        editMessageId: groupMessageId,
        captionOnly: true, // same photo the invite message already has
        buttons: startButton,
      })

      const renderDM = async (side: Side, state: TradeState, items: Map<number, Item>, photoUrl: string) => {
        const chatId = state.dmChat[side]
        if (!chatId) return
        const theirs = sayTo[side]
        const messageId = await reply(sideCtx(ctx, parties[side].telegramId, parties[side].name, chatId), {
          content: `${offersContent(theirs, state.offers, items)}\n\n${fill(theirs.t.trade.dmFooter, { hint: theirs.t.trade[what].dmHint })}`,
          photoUrl,
          buttons: [{ text: theirs.t.trade.ready, quickView: { handler: kind.readyHandler, arg: '' } }],
          editMessageId: state.dmMessageId[side],
        })
        if (messageId && messageId !== state.dmMessageId[side]) await setDmMessage(workflowID, side, messageId)
      }

      const deadline = Date.now() + TRADE_TIMEOUT_SECONDS * 1000
      let final: TradeState | null = null
      while (true) {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
        const event = await DBOS.recv<NegotiationEvent>(NEGOTIATION_TOPIC, remaining)
        if (!event) break
        if (event.type === 'dmOpened' && event.chatId) await setDmChat(workflowID, sideOf(event.clickerUserId), event.chatId)

        const state = await loadState(workflowID)
        if (!state) break // expired, or cancelled with /clear

        // nothing after this point reads the state again, so what both sides confirm is exactly what is traded
        if (state.ready.proposer && state.ready.target) {
          final = state
          break
        }

        const items = await loadItems(state.offers)
        const photoUrl = await renderImage(state.offers, items)
        // one at a time: concurrent steps get their ids in whatever order they reach them, which a replay may not repeat
        await renderDM('proposer', state, items, photoUrl)
        await renderDM('target', state, items, photoUrl)
        await reply(ctx, {
          content: `${offersContent(say, state.offers, items)}\n\n${t.trade.join}`,
          photoUrl,
          editMessageId: groupMessageId,
          buttons: startButton,
        })
      }

      if (!final) {
        await deleteMsg(ctx, groupMessageId)
        await reply(ctx, t.trade.timedOut)
        return
      }

      for (const side of SIDES) {
        const chatId = final.dmChat[side]
        if (!chatId) continue
        await reply(sideCtx(ctx, parties[side].telegramId, parties[side].name, chatId), {
          content: sayTo[side].t.trade.backToChat,
          buttons: [{ text: sayTo[side].t.trade.backButton, url: groupMessageLink(ctx, groupMessageId) }],
        })
      }

      const items = await loadItems(final.offers)
      const offers = final.offers
      const finalImage = await renderImage(offers, items)

      const done: Record<Side, boolean> = { proposer: false, target: false }
      const finalizeContent = (waitingLine: string) =>
        `${offersContent(say, offers, items)}\n\n${t.trade.finalizeHelp}\n\n${waitingLine}`

      const finalize = await awaitMultiPartyChoice<'finalize' | 'cancel'>(
        ctx,
        FINALIZE_EVENT,
        { content: finalizeContent(t.trade.waitingBoth), photoUrl: finalImage, editMessageId: groupMessageId },
        [{ title: t.trade.finalize, data: 'finalize', color: 'success' }, { title: t.common.cancel, data: 'cancel', color: 'danger' }],
        [proposerTelegramId, targetTelegramId],
        (c) => {
          if (c.data === 'cancel') return true
          done[sideOf(c.clickerUserId)] = true
          return done.proposer && done.target
        },
        TRADE_TIMEOUT_SECONDS,
        async (_choice, buttons) => {
          await reply(ctx, {
            content: finalizeContent(fill(t.trade.waiting, { name: m(done.proposer ? 'target' : 'proposer') })),
            photoUrl: finalImage,
            editMessageId: groupMessageId,
            captionOnly: true,
            buttonRows: buttons,
          })
        },
      )

      if (!finalize || finalize.data === 'cancel') {
        await deleteMsg(ctx, groupMessageId)
        await reply(ctx, finalize ? fill(t.trade.lastMinute, both) : t.trade.timedOut)
        return
      }

      const toList = (offer: Offer): OfferItem[] => Object.entries(offer).map(([id, count]) => ({ id: Number(id), count }))
      let result: Awaited<ReturnType<TradeKind['execute']>>
      try {
        result = await kind.execute(parties.proposer, toList(offers.proposer), parties.target, toList(offers.target), ctx, say)
      } catch (e) {
        await deleteMsg(ctx, groupMessageId)
        const lackingUserId = kind.insufficientUserId(e)
        if (lackingUserId === undefined) {
          await reportTransferFailure(ctx, prefix, e)
          return
        }
        const who = lackingUserId === parties.proposer.userId ? parties.proposer : parties.target
        await reply(ctx, fill(text.insufficient, { name: escapeMarkdown(who.name) }))
        return
      }

      await deleteMsg(ctx, groupMessageId)
      await reply(ctx, {
        content: [offersContent(say, offers, items, true), result.completionLines.join('\n')].filter(Boolean).join('\n\n'),
        photoUrl: finalImage,
      })
      await result.announce?.()
    } finally {
      await releaseLock(proposerTelegramId, workflowID)
      await releaseLock(targetTelegramId, workflowID)
      await deleteState(workflowID)
    }
  }

  return { kind, lockKey, tryAcquireLock, getActiveSide, modifyOffer, handleItemButton, markReady, openDm, cancel, run }
}

export type Trade = ReturnType<typeof createTrade>
