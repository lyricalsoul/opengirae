import { CardsDB, InsufficientCardError } from '@girae/database/cards'
import { DiscotecaDB, InsufficientDiscotecaEntryError } from '@girae/database/discoteca'
import { EconomyDB } from '@girae/database/economy'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { emitCardsNew } from '../../loaders/hooks'
import { resolveCardByIdOrName, resolveDiscotecaEntryByIdOrName } from '../commandArguments'
import { createTrade } from './negotiation'

export const cardTrade = createTrade({
  prefix: 'trade',
  emoji: '🃏',
  readyHandler: 'tradeReady',
  text: {
    self: 'Você não pode trocar cartas com você mesmo! 😅',
    banned: 'Esse usuário está banido de usar a Giraê e não pode realizar trocas de cartas.',
    alreadyTrading: 'Você já está em uma troca de cartas...\nFinalize-a para trocar mais cartas.',
    partnerTrading: 'Esse usuário já está em uma troca de cartas...\nDeixe ele terminar para poder trocar com você.',
    noun: 'cartas',
    dmHint: 'Use `/add` ou `/remove <id ou nome>` para adicionar ou tirar cartas rapidamente.',
    chosen: 'cards',
    notTrading: 'Você não está em uma troca de cartas...',
    emptyOffer: '_Nenhum card até agora._',
    nothingOffered: 'Você não adicionou nenhuma carta...',
    removedItem: 'card removido',
    added: 'Carta adicionada.',
    removed: 'Carta removida.',
    notInOffer: 'Essa carta não está na troca! 😅',
    maxItems: 'Você só pode trocar 3 cards de uma vez! 😅',
    cannotAddMore: name => `Você não pode adicionar mais ${name ?? 'carta'}s à troca - você já colocou todos os que tem! 😅`,
    insufficient: who => `Não foi possível completar a troca: **${who}** não tem mais uma das cartas oferecidas.`,
  },
  resolve: resolveCardByIdOrName,
  getAvailable: async (userId, cardId) => {
    const owned = await CardsDB.getUserCard(userId, cardId)
    return owned?.count ? { count: owned.count } : { refusal: 'Você não tem essa carta...' }
  },
  getItem: async (cardId) => {
    const card = await CardsDB.getCardWithDetails(cardId)
    return card && { name: card.name, label: `${card.rarityEmoji} \`${card.id}\`. **${escapeMarkdown(card.name)}**`, imageUrl: card.imageUrl }
  },
  execute: async (proposer, proposerOffer, target, targetOffer, ctx) => {
    const toCards = (offer: typeof proposerOffer) => offer.map(({ id, count }) => ({ cardId: id, count }))
    const rate = await EconomyDB.getIncomeInflationRate()
    const { crossings } = await CardsDB.executeTrade(proposer.userId, toCards(proposerOffer), target.userId, toCards(targetOffer), rate)
    const gains = [proposer, target].map(party => ({ party, crossings: crossings.filter(c => c.userId === party.userId) }))
    return {
      completionLines: gains.flatMap(({ party, crossings }) => crossings.flatMap(c => c.completedSubcategories ?? [])
        .map(c => `🎉 ${mention(ctx.message.platform, party.telegramId, party.name)} completou a coleção **${escapeMarkdown(c.subcategoryName)}**!`)),
      announce: async () => {
        for (const { party, crossings } of gains) await emitCardsNew(party.userId, party.telegramId, party.name, ctx.message.platform, crossings)
      },
    }
  },
  insufficientUserId: e => e instanceof InsufficientCardError ? e.userId : undefined,
})

export const discotecaTrade = createTrade({
  prefix: 'tradedisco',
  emoji: '💽',
  readyHandler: 'tradeReadyDisco',
  text: {
    self: 'Você não pode trocar itens com você mesmo! 😅',
    banned: 'Esse usuário está banido de usar a Giraê e não pode realizar trocas.',
    alreadyTrading: 'Você já está em uma troca da Discoteca...\nFinalize-a para trocar mais itens.',
    partnerTrading: 'Esse usuário já está em uma troca da Discoteca...\nDeixe ele terminar para poder trocar com você.',
    noun: 'álbuns/singles',
    dmHint: 'Use `/adddisco` ou `/removedisco <id ou nome>` para adicionar ou tirar itens rapidamente.',
    chosen: 'itens',
    notTrading: 'Você não está em uma troca da Discoteca...',
    emptyOffer: '_Nenhum item até agora._',
    nothingOffered: 'Você não adicionou nenhum item...',
    removedItem: 'item removido',
    added: 'Item adicionado.',
    removed: 'Item removido.',
    notInOffer: 'Esse item não está na troca! 😅',
    maxItems: 'Você só pode trocar 3 itens de uma vez! 😅',
    cannotAddMore: name => `Você não pode adicionar mais ${name ?? 'itens'} à troca - você já colocou todos os que tem! 😅`,
    insufficient: who => `Não foi possível completar a troca: **${who}** não tem mais um dos itens oferecidos, ou ele deixou de estar trocável.`,
  },
  resolve: resolveDiscotecaEntryByIdOrName,
  getAvailable: async (userId, entryId) => {
    const owned = await DiscotecaDB.getUserDiscoteca(userId, entryId)
    if (!owned?.count) return { refusal: 'Você não tem esse item...' }
    // enforced again when the trade executes - checked here too for a clear message instead of a late failure.
    if (!(await DiscotecaDB.isEntryTradable(userId, entryId))) return { refusal: 'Esse item não está marcado como trocável. Use /trocodisco primeiro.' }
    return { count: owned.count }
  },
  getItem: async (entryId) => {
    const entry = await DiscotecaDB.getEntryWithDetails(entryId)
    return entry && { name: entry.name, label: `${entry.type === 'album' ? '💽' : '🎵'} \`${entry.id}\`. **${escapeMarkdown(entry.name)}**`, imageUrl: entry.artworkUrl }
  },
  execute: async (proposer, proposerOffer, target, targetOffer) => {
    const toEntries = (offer: typeof proposerOffer) => offer.map(({ id, count }) => ({ entryId: id, count }))
    const rate = await EconomyDB.getIncomeInflationRate()
    await CardsDB.executeMixedTrade(proposer.userId, [], toEntries(proposerOffer), target.userId, [], toEntries(targetOffer), rate)
    return { completionLines: [] }
  },
  insufficientUserId: e => e instanceof InsufficientDiscotecaEntryError ? e.userId : undefined,
})

export const TRADES = [cardTrade, discotecaTrade]
export const tradeByStartPayload = new Map([['trade', cardTrade], ['tradedisco', discotecaTrade]])
