import { DBOS } from '@dbos-inc/dbos-sdk'
import { DISCOTECA_CATEGORY_ID, DRAW_TIMEOUT_SECONDS } from '@girae/database/constants'
import { CardsDB } from '@girae/database/cards'
import { eventState } from '@girae/database/eventRules'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { SITE_JOB_MAX_AGE_MS, type DrawnMany, type DrawnOne, type NoDraw, type OpenDraw, type SiteAnswer, type SiteAsk, type SiteCollection } from '@girae/common/queue/site'
import { emitCardsNew, emitDiscoNew } from '../../loaders/hooks'
import { wantedAmong } from '../cards/wanted'
import { dmCtx } from '../users/dm'
import { drawCard, drawEntry, planBatch, rollAndSpend, runBatch, type Choice } from './draw'
import { claimGirar, getGirarActive, releaseGirar } from './girarClaim'

// draws made on the site. the same rules as /girar, with a page where the messages would be

type Offer = Omit<OpenDraw, 'drawId'> | NoDraw | { state: 'busy' }

const OFFER = 'offer'
const COLLECTION = 'collection'
const RESULT = 'result'
const EVENT_WAIT_SECONDS = 10
const CHAT = 'site'

// a draw's id says whose it is, so nobody can answer someone else's
const ownerPrefix = (userId: number) => `web:${userId}:`
const author = (userId: number) => `web:${userId}`

const shown = ({ id, name, emoji, categoryId, entryType }: Choice): SiteCollection => ({ id, name, emoji, categoryId, entryType })

type Gains = { cards: Parameters<typeof emitCardsNew>[4]; entries: Parameters<typeof emitDiscoNew>[4] }

// the notices of a full collection or a cativeiro go to the player's chat, when they have one. the page says it too
async function notify(userId: number, { cards, entries }: Gains) {
  const dm = await dmCtx(userId)
  if (!dm) return
  const { author, platform } = dm.ctx.message
  await emitCardsNew(userId, author.id, author.name, platform, cards)
  await emitDiscoNew(userId, author.id, author.name, platform, entries)
}

const completedOf = (completed: { subcategoryName: string; coinsAwarded: number }[]) => completed.map(c => ({ name: c.subcategoryName, coins: c.coinsAwarded }))

async function drawFrom(user: Parameters<typeof drawCard>[0], choice: Choice): Promise<{ result: DrawnOne | NoDraw; gains: Gains }> {
  const nothing = { result: { state: 'empty' as const }, gains: { cards: [], entries: [] } }
  if (choice.entryType) {
    const drawn = await drawEntry(user, choice.id)
    if (!drawn?.details) return nothing
    const { gain, details } = drawn
    return {
      result: {
        state: 'drawn', from: shown(choice), completed: [],
        card: { id: details.id, name: details.name, imageUrl: details.artworkUrl, rarity: details.rarityName, collection: details.artistName, entryType: details.type, tags: [], count: gain.newCount, threshold: details.cativeiroThreshold },
      },
      gains: { cards: [], entries: [gain] },
    }
  }
  const drawn = await drawCard(user, choice)
  if (!drawn) return nothing
  const { card, details, tags, count, previousCount, completed } = drawn
  return {
    result: {
      state: 'drawn', from: shown(choice), completed: completedOf(completed), wanted: await wantedAmong(user.id, [card]),
      card: { id: card.id, name: card.name, imageUrl: card.imageUrl, rarity: details?.rarityName ?? '', collection: details?.subcategoryName ?? choice.name, tags, count, threshold: details?.cativeiroThreshold ?? null },
    },
    gains: { cards: [{ cardId: card.id, previousCount, newCount: count, completedSubcategories: completed }], entries: [] },
  }
}

export class SiteDraw {
  @DBOS.workflow()
  static async run(userId: number, categoryId: number) {
    const id = DBOS.workflowID!
    if (!(await claimGirar(author(userId), CHAT, { workflowID: id, kind: 'interactive' }))) {
      await DBOS.setEvent<Offer>(OFFER, { state: 'busy' })
      return
    }
    let gains: Gains | undefined
    try {
      const user = await UsersDB.getUserById(userId)
      if (!user) return
      const rolled = await rollAndSpend(user, categoryId)
      if (rolled.state !== 'ok') {
        await DBOS.setEvent<Offer>(OFFER, rolled)
        return
      }
      const until = await DBOS.now() + DRAW_TIMEOUT_SECONDS * 1000
      await DBOS.setEvent<Offer>(OFFER, { state: 'open', categoryId, missed: rolled.missed, until, options: rolled.options.map(shown) })

      const chosen = await DBOS.recv<number>(COLLECTION, DRAW_TIMEOUT_SECONDS)
      const choice = rolled.options.find(o => o.id === chosen)
      if (!choice) {
        await DBOS.setEvent<NoDraw>(RESULT, { state: 'expired' })
        return
      }
      const drawn = await drawFrom(user, choice)
      gains = drawn.gains
      await DBOS.setEvent(RESULT, drawn.result)
    } finally {
      await releaseGirar(author(userId), CHAT, id)
    }
    // after the page has its answer: a message can take a minute
    if (gains) await notify(userId, gains)
  }
}

const isRunning = async (drawId: string) => (await DBOS.getWorkflowStatus(drawId))?.status === 'PENDING'

// the draw this player already paid for and hasn't finished, from this tab or another one
async function openDraw(userId: number): Promise<OpenDraw | undefined> {
  const drawId = (await getGirarActive(author(userId), CHAT))?.workflowID
  if (!drawId || !(await isRunning(drawId))) return undefined
  const offer = await DBOS.getEvent<Offer>(drawId, OFFER, EVENT_WAIT_SECONDS)
  return offer?.state === 'open' ? { ...offer, drawId } : undefined
}

// in a chat the buttons are the check, and here the id comes from a page. an event that ended passes, so the answer can say it did
async function isKnown(categoryId: number) {
  if (categoryId === DISCOTECA_CATEGORY_ID) return SettingsDB.isDiscotecaEnabled()
  const category = (await CardsDB.getCategories()).find(c => c.id === categoryId)
  return !!category && !category.isHidden && eventState(category) !== 'scheduled'
}

async function start(userId: number, categoryId: number): Promise<SiteAnswer> {
  const open = await openDraw(userId)
  if (open) return open
  if (!(await isKnown(categoryId))) return { state: 'unavailable' }
  const drawId = `${ownerPrefix(userId)}${crypto.randomUUID()}`
  await DBOS.startWorkflow(SiteDraw, { workflowID: drawId }).run(userId, categoryId)
  const offer = await DBOS.getEvent<Offer>(drawId, OFFER, EVENT_WAIT_SECONDS)
  if (offer?.state === 'open') return { ...offer, drawId }
  // two clicks at once: both get the draw of the first
  if (offer?.state === 'busy') return await openDraw(userId) ?? { state: 'failed' }
  return offer ?? { state: 'failed' }
}

async function choose(userId: number, drawId: string, collectionId: number): Promise<SiteAnswer> {
  if (!drawId.startsWith(ownerPrefix(userId))) return { state: 'expired' }
  const offer = await DBOS.getEvent<Offer>(drawId, OFFER, 0)
  if (offer?.state !== 'open') return { state: 'expired' }
  if (!offer.options.some(o => o.id === collectionId)) return { state: 'failed' }
  // the workflow reads one message, so a second click gets the card of the first
  if (await isRunning(drawId)) await DBOS.send(drawId, collectionId, COLLECTION)
  const result = await DBOS.getEvent<DrawnOne | NoDraw>(drawId, RESULT, await isRunning(drawId) ? EVENT_WAIT_SECONDS : 0)
  // a deploy cancels the draws of the version before it
  return result ?? { state: await isRunning(drawId) ? 'failed' : 'expired' }
}

async function many(userId: number, quantity: number, where: Extract<SiteAsk, { do: 'many' }>['where']): Promise<SiteAnswer> {
  const user = await UsersDB.getUserById(userId)
  if (!user || user.usedDraws >= user.maxDraws) return { state: 'spent' }
  if (typeof where === 'object' && !(await isKnown(where.categoryId))) return { state: 'unavailable' }
  const plan = await planBatch(userId, where)
  if (plan.state !== 'ok') return plan
  if (where === 'any') plan.categoryIds.sort(() => Math.random() - 0.5)

  const { draws, countsByCard, countsByEntry } = await runBatch(user, Math.min(quantity, user.maxDraws - user.usedDraws), plan)
  if (draws.length === 0) return { state: 'empty' }

  const isNew = new Set([...countsByCard.filter(c => c.previousCount === 0).map(c => `c${c.cardId}`), ...countsByEntry.filter(c => c.previousCount === 0).map(c => `e${c.entryId}`)])
  const cards: DrawnMany['cards'] = [...Map.groupBy(draws, d => `${d.entryType ? 'e' : 'c'}${d.card.id}`)]
    .sort(([, [a]], [, [b]]) => a!.card.rarityWeight - b!.card.rarityWeight)
    .map(([key, same]) => {
      const { card: { id, name, imageUrl }, subcategoryName, entryType } = same[0]!
      return { id, name, imageUrl, collection: subcategoryName, entryType, count: same.length, isNew: isNew.has(key) }
    })
  const wanted = await wantedAmong(userId, draws.filter(d => !d.entryType).map(d => d.card))
  // not awaited: the page shouldn't wait for a chat
  void notify(userId, { cards: countsByCard, entries: countsByEntry }).catch(() => {})
  return { state: 'many', used: draws.length, cards, completed: completedOf(countsByCard.flatMap(c => c.completedSubcategories ?? [])), wanted }
}

export async function answerSite(ask: SiteAsk, askedAt: number): Promise<SiteAnswer> {
  if (Date.now() - askedAt > SITE_JOB_MAX_AGE_MS) return { state: 'failed' }
  if (ask.do === 'current') return await openDraw(ask.userId) ?? { state: 'none' }
  if (ask.do === 'start') return start(ask.userId, ask.categoryId)
  if (ask.do === 'choose') return choose(ask.userId, ask.drawId, ask.collectionId)
  return many(ask.userId, ask.quantity, ask.where)
}
