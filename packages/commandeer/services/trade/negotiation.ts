import { DBOS } from '@dbos-inc/dbos-sdk'
import { UsersDB } from '@girae/database/users'
import { DEFAULT_AVATAR_URL } from '@girae/database/constants'
import { rawClient } from '@girae/common/queue'
import { reply, deleteMsg, awaitMultiPartyChoice } from '@girae/common/dbos/messaging'
import { maybeStep } from '@girae/common/dbos/maybeStep'
import { generateTradeImage } from '@girae/common/ditto'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { error } from '@girae/common/logger'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { getBotUsername } from '../botInfo'
import type { ParseOutcome } from '../commandArguments'
import { reportTransferFailure } from '../donations/shared'
import { sideCtx } from '../syntheticCtx'
import { acquireWorkflowLock, releaseWorkflowLock, WORKFLOW_LOCK_TTL_SECONDS } from '../workflowLock'

const INACTIVITY_TIMEOUT_SECONDS = 30 * 60
const MAX_ITEMS_PER_SIDE = 3
const FALLBACK_TRADE_IMAGE = 'https://placehold.co/1200x630/png'
const MUTATE_LOCK_TTL_MS = 3000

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
export interface TradeParty { userId: number; telegramId: string; name: string }

export interface TradeKind {
  // namespaces every redis key and event, and doubles as the /start payload
  prefix: string
  emoji: string
  readyHandler: string
  text: {
    self: string
    banned: string
    alreadyTrading: string
    partnerTrading: string
    // "você quer trocar ... com"
    noun: string
    dmHint: string
    chosen: string
    notTrading: string
    emptyOffer: string
    nothingOffered: string
    removedItem: string
    added: string
    removed: string
    notInOffer: string
    maxItems: string
    cannotAddMore: (name: string | undefined) => string
    insufficient: (who: string) => string
  }
  resolve: (raw: string) => Promise<ParseOutcome>
  // how many copies the user can offer, or why they can't offer this item at all
  getAvailable: (userId: number, itemId: number) => Promise<{ count: number } | { refusal: string }>
  getItem: (itemId: number) => Promise<{ name: string; label: string; imageUrl: string | null } | undefined>
  // moves the items atomically. Throws an error for which insufficientUserId returns the user who no longer has theirs.
  execute: (proposer: TradeParty, proposerOffer: OfferItem[], target: TradeParty, targetOffer: OfferItem[], ctx: IncomingCommand) =>
    Promise<{ completionLines: string[]; announce?: () => Promise<void> }>
  insufficientUserId: (e: unknown) => number | undefined
}

const emptyState = (proposerTelegramId: string, targetTelegramId: string): TradeState => ({
  proposerTelegramId,
  targetTelegramId,
  offers: { proposer: {}, target: {} },
  ready: { proposer: false, target: false },
  dmChat: {},
  dmMessageId: {},
})

function groupMessageLink(chatId: string, messageId: string): string {
  const idNum = Number(chatId)
  if (isNaN(idNum)) return `https://t.me/${chatId.replace('@', '')}/${messageId}`
  const stripped = chatId.startsWith('-100') ? chatId.slice(4) : chatId.replace('-', '')
  return `https://t.me/c/${stripped}/${messageId}`
}

// the whole two-sided negotiation (invite, DMs, offers, finalize), shared by /trade and /tradedisco. Each kind has its own key prefix, so one user can be in one of each at once.
export function createTrade(kind: TradeKind) {
  const { prefix, text } = kind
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
  async function updateState<T>(workflowID: string, change: (state: TradeState) => T): Promise<T | null> {
    const key = `${prefix}:mutate:${workflowID}`
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await rawClient.set(key, '1', { NX: true, PX: MUTATE_LOCK_TTL_MS }) !== 'OK') {
        await Bun.sleep(50)
        continue
      }
      try {
        const raw = await rawClient.get(stateKey(workflowID))
        if (!raw) return null
        const state: TradeState = JSON.parse(raw)
        const result = change(state)
        await saveState(workflowID, state)
        return result
      } finally {
        await rawClient.del(key)
      }
    }
    throw new Error(`${prefix}: could not acquire state lock`)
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

  async function modifyOffer(telegramId: string, platform: Platform, itemId: number, action: 'add' | 'remove', count = 1): Promise<{ ok: boolean; message: string }> {
    const refuse = (message: string) => ({ ok: false, message })
    const active = await getActiveSide(telegramId)
    if (!active) return refuse(text.notTrading)
    const { workflowID, side } = active

    let refusal: string | undefined | null
    if (action === 'add') {
      const user = await UsersDB.getUserByPlatformAccount(platform, telegramId)
      if (!user) return refuse('Erro ao processar.')
      const available = await kind.getAvailable(user.id, itemId)
      if ('refusal' in available) return refuse(available.refusal)
      const item = await kind.getItem(itemId)

      refusal = await updateState(workflowID, ({ offers }) => {
        const offer = offers[side]
        const alreadyInOffer = offer[itemId] ?? 0
        if (alreadyInOffer >= available.count) return text.cannotAddMore(item?.name)
        if (Object.values(offer).reduce((a, b) => a + b, 0) + count > MAX_ITEMS_PER_SIDE) return text.maxItems
        if (alreadyInOffer + count > available.count) return `Você só tem ${available.count}.`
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
    const [action, id] = arg.split(':')
    const itemId = parseInt(id ?? '', 10)
    if ((action !== 'add' && action !== 'remove') || isNaN(itemId)) return 'Erro ao processar.'
    return (await modifyOffer(telegramId, platform, itemId, action)).message
  }

  async function markReady(telegramId: string): Promise<string> {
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
    return 'Certo! Agora, aguarde o outro usuário ficar pronto.'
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

  async function formatOffer(offer: Offer): Promise<string> {
    const entries = Object.entries(offer)
    if (entries.length === 0) return text.emptyOffer
    const lines = await Promise.all(entries.map(async ([id, count]) => {
      const item = await kind.getItem(Number(id))
      return `${item?.label ?? `\`${id}\`. *${text.removedItem}*`}${count > 1 ? ` (\`${count}x\`)` : ''}`
    }))
    return lines.join('\n')
  }

  async function offerImages(offer: Offer): Promise<string[]> {
    const items = await Promise.all(Object.keys(offer).map(id => kind.getItem(Number(id))))
    return items.flatMap(item => item?.imageUrl ?? [])
  }

  // the body of the command's workflow
  async function run(ctx: IncomingCommand, targetTelegramId: string): Promise<void> {
    const workflowID = ctx.workflowIDToBeAssigned
    const platform = ctx.message.platform as Platform
    const proposerTelegramId = ctx.message.author.id

    if (targetTelegramId === proposerTelegramId) {
      await reply(ctx, text.self)
      return
    }

    const proposerUser = await UsersDB.getUserByPlatformAccount(platform, proposerTelegramId)
    if (!proposerUser) return
    if (proposerUser.isBanned) {
      await reply(ctx, text.banned)
      return
    }

    const targetUser = await UsersDB.getUserByPlatformAccount(platform, targetTelegramId)
    if (!targetUser) {
      await reply(ctx, 'O usuário mencionado nunca usou a bot! Talvez você marcou a pessoa errada?')
      return
    }
    if (targetUser.isBanned) {
      await reply(ctx, text.banned)
      return
    }

    const parties: Record<Side, TradeParty> = {
      proposer: { userId: proposerUser.id, telegramId: proposerTelegramId, name: proposerUser.displayName },
      target: { userId: targetUser.id, telegramId: targetTelegramId, name: targetUser.displayName },
    }
    const m = (side: Side) => mention(ctx.message.platform, parties[side].telegramId, parties[side].name)
    const sideOf = (telegramId: string): Side => telegramId === targetTelegramId ? 'target' : 'proposer'
    const both = `${m('proposer')} e ${m('target')}`

    const renderImage = async (offers: TradeState['offers']): Promise<string> => {
      const [proposerImages, targetImages] = await Promise.all([offerImages(offers.proposer), offerImages(offers.target)])
      const image = await generateTradeImage({
        user1: { avatarURL: proposerUser.avatarUrl || DEFAULT_AVATAR_URL, name: parties.proposer.name, cards: proposerImages },
        user2: { avatarURL: targetUser.avatarUrl || DEFAULT_AVATAR_URL, name: parties.target.name, cards: targetImages },
      }).catch((e) => {
        error(prefix, `generateTradeImage failed: ${e}`)
        return null
      })
      return image?.url ?? FALLBACK_TRADE_IMAGE
    }

    const offersContent = (header: string, verb: string, offers: Record<Side, string>) =>
      `💱 Troca entre ${both}${header}\n\n${SIDES.map(side => `${kind.emoji} **${escapeMarkdown(parties[side].name)}** ${verb}:\n\n${offers[side]}`).join('\n\n')}`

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
      const inviteImage = await renderImage({ proposer: {}, target: {} })

      const invite = await awaitMultiPartyChoice<'accept' | 'decline'>(
        ctx,
        INVITE_EVENT,
        {
          content: `${m('target')}, você quer trocar ${text.noun} com ${m('proposer')}?\n\n${m('proposer')}, você ainda pode cancelar clicando em recusar!`,
          photoUrl: inviteImage,
        },
        [{ title: '✅ Aceitar', data: 'accept', color: 'success' }, { title: '❌ Recusar', data: 'decline', color: 'danger' }],
        [proposerTelegramId, targetTelegramId],
        (c) => c.data === 'decline' || c.clickerUserId === targetTelegramId,
        INACTIVITY_TIMEOUT_SECONDS,
      )

      if (!invite) {
        await reply(ctx, 'A troca expirou por inatividade. 😴')
        return
      }
      if (invite.data === 'decline') {
        await reply(ctx, {
          content: `A troca entre vocês foi ${invite.clickerUserId === targetTelegramId ? 'recusada' : 'cancelada'}. 😢`,
          photoUrl: inviteImage,
          editMessageId: invite.messageId,
          captionOnly: true,
        })
        return
      }

      if (!invite.messageId) return // clicks always carry a messageId
      const groupMessageId = invite.messageId
      const startButton = [{ text: '💱 Iniciar troca', url: `https://t.me/${await getBotUsername()}?start=${prefix}` }]

      // opened before the button is shown, or a fast click finds no trade
      await openState(workflowID, proposerTelegramId, targetTelegramId)
      await reply(ctx, {
        content: `Hora de trocar, ${both}! 🤝\n\nCliquem no botão abaixo para inicar a troca.`,
        photoUrl: inviteImage,
        editMessageId: groupMessageId,
        captionOnly: true, // same photo the invite message already has
        buttons: startButton,
      })

      const renderDM = async (side: Side, state: TradeState, content: string, photoUrl: string) => {
        const chatId = state.dmChat[side]
        if (!chatId) return
        const messageId = await reply(sideCtx(ctx, parties[side].telegramId, parties[side].name, chatId), {
          content: `${content}\n\nQuando estiverem prontos, clique no botão abaixo.\n${text.dmHint}\nPara cancelar, use /clear.`,
          photoUrl,
          buttons: [{ text: '🤝 Estou pronto', quickView: { handler: kind.readyHandler, arg: '' } }],
          editMessageId: state.dmMessageId[side],
        })
        if (messageId && messageId !== state.dmMessageId[side]) await setDmMessage(workflowID, side, messageId)
      }

      const deadline = Date.now() + INACTIVITY_TIMEOUT_SECONDS * 1000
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

        const [proposerOffer, targetOffer, photoUrl] = await Promise.all([
          formatOffer(state.offers.proposer),
          formatOffer(state.offers.target),
          renderImage(state.offers),
        ])
        const content = offersContent('', 'está oferecendo', { proposer: proposerOffer, target: targetOffer })
        // one at a time: concurrent steps get their ids in whatever order they reach them, which a replay may not repeat
        await renderDM('proposer', state, content, photoUrl)
        await renderDM('target', state, content, photoUrl)
        await reply(ctx, {
          content: `${content}\n\nCliquem no botão abaixo para participar da troca.`,
          photoUrl,
          editMessageId: groupMessageId,
          buttons: startButton,
        })
      }

      if (!final) {
        await deleteMsg(ctx, groupMessageId)
        await reply(ctx, 'A troca expirou por inatividade. 😴')
        return
      }

      for (const side of SIDES) {
        const chatId = final.dmChat[side]
        if (!chatId) continue
        await reply(sideCtx(ctx, parties[side].telegramId, parties[side].name, chatId), {
          content: `Agora que vocês escolheram seus ${text.chosen}, cliquem no botão abaixo para voltar ao chat e finalizar sua troca.`,
          buttons: [{ text: '🔙 Voltar à mensagem para confirmar a troca', url: groupMessageLink(ctx.message.chat.id, groupMessageId) }],
        })
      }

      const offerTexts = { proposer: await formatOffer(final.offers.proposer), target: await formatOffer(final.offers.target) }
      const finalImage = await renderImage(final.offers)

      const done: Record<Side, boolean> = { proposer: false, target: false }
      const finalizeContent = (waitingLine: string) =>
        `${offersContent('', 'está oferecendo', offerTexts)}\n\nCliquem em ✅ Finalizar troca para finalizar a troca, ou ❌ Cancelar para cancelar a troca.\nAtenção: a troca será desfeita caso um dos usuários clique em cancelar. Preste atenção!\n\n${waitingLine}`

      const finalize = await awaitMultiPartyChoice<'finalize' | 'cancel'>(
        ctx,
        FINALIZE_EVENT,
        { content: finalizeContent('⌛ Aguardando usuários.'), photoUrl: finalImage, editMessageId: groupMessageId },
        [{ title: '✅ Finalizar troca', data: 'finalize', color: 'success' }, { title: '❌ Cancelar', data: 'cancel', color: 'danger' }],
        [proposerTelegramId, targetTelegramId],
        (c) => {
          if (c.data === 'cancel') return true
          done[sideOf(c.clickerUserId)] = true
          return done.proposer && done.target
        },
        INACTIVITY_TIMEOUT_SECONDS,
        async (_choice, buttons) => {
          await reply(ctx, {
            content: finalizeContent(`⌛ Aguardando ${m(done.proposer ? 'target' : 'proposer')}.`),
            photoUrl: finalImage,
            editMessageId: groupMessageId,
            captionOnly: true,
            buttonRows: buttons,
          })
        },
      )

      if (!finalize || finalize.data === 'cancel') {
        await deleteMsg(ctx, groupMessageId)
        await reply(ctx, finalize ? `😬 Vish... ${both} cancelaram a troca de última hora. Brigaram?` : 'A troca expirou por inatividade. 😴')
        return
      }

      const items = (offer: Offer): OfferItem[] => Object.entries(offer).map(([id, count]) => ({ id: Number(id), count }))
      let result: Awaited<ReturnType<TradeKind['execute']>>
      try {
        result = await kind.execute(parties.proposer, items(final.offers.proposer), parties.target, items(final.offers.target), ctx)
      } catch (e) {
        await deleteMsg(ctx, groupMessageId)
        const lackingUserId = kind.insufficientUserId(e)
        if (lackingUserId === undefined) {
          await reportTransferFailure(ctx, prefix, 'troca', e)
          return
        }
        const who = lackingUserId === parties.proposer.userId ? parties.proposer : parties.target
        await reply(ctx, text.insufficient(escapeMarkdown(who.name)))
        return
      }

      await deleteMsg(ctx, groupMessageId)
      await reply(ctx, {
        content: [offersContent(' FINALIZADA! ✅', 'ofereceu', offerTexts), result.completionLines.join('\n')].filter(Boolean).join('\n\n'),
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
