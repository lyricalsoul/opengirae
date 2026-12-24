import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import { EconomyDB } from '@girae/database/economy'
import { fill } from '@girae/i18n'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { emitCardsNew, emitDiscoNew } from '../../loaders/hooks'
import { cardItems, discotecaItems } from '../items'
import { createTrade } from './negotiation'

export const cardTrade = createTrade({
  ...cardItems,
  prefix: 'trade',
  readyHandler: 'tradeReady',
  isLocked: async () => false,
  execute: async (proposer, proposerOffer, target, targetOffer, ctx, { t }) => {
    const toCards = (offer: typeof proposerOffer) => offer.map(({ id, count }) => ({ cardId: id, count }))
    const rate = await EconomyDB.getIncomeInflationRate()
    const { crossings } = await CardsDB.executeTrade(proposer.userId, toCards(proposerOffer), target.userId, toCards(targetOffer), rate)
    const gains = [proposer, target].map(party => ({ party, crossings: crossings.filter(c => c.userId === party.userId) }))
    return {
      completionLines: gains.flatMap(({ party, crossings }) => crossings.flatMap(c => c.completedSubcategories ?? [])
        .map(c => fill(t.trade.completed, { user: mention(ctx.message.platform, party.telegramId, party.name), name: escapeMarkdown(c.subcategoryName) }))),
      announce: async () => {
        for (const { party, crossings } of gains) await emitCardsNew(party.userId, party.telegramId, party.name, ctx.message.platform, crossings)
      },
    }
  },
})

export const discotecaTrade = createTrade({
  ...discotecaItems,
  prefix: 'tradedisco',
  readyHandler: 'tradeReadyDisco',
  // enforced again when the trade executes - checked early for a clear message instead of a late failure.
  isLocked: async (userId, entryId) => !(await DiscotecaDB.isEntryTradable(userId, entryId)),
  execute: async (proposer, proposerOffer, target, targetOffer, ctx) => {
    const toEntries = (offer: typeof proposerOffer) => offer.map(({ id, count }) => ({ entryId: id, count }))
    const rate = await EconomyDB.getIncomeInflationRate()
    const { entryGains } = await CardsDB.executeMixedTrade(proposer.userId, [], toEntries(proposerOffer), target.userId, [], toEntries(targetOffer), rate)
    return {
      completionLines: [],
      announce: async () => {
        for (const party of [proposer, target]) {
          await emitDiscoNew(party.userId, party.telegramId, party.name, ctx.message.platform, entryGains.filter(g => g.userId === party.userId))
        }
      },
    }
  },
})

export const TRADES = [cardTrade, discotecaTrade]
export const tradeByStartPayload = new Map([['trade', cardTrade], ['tradedisco', discotecaTrade]])
