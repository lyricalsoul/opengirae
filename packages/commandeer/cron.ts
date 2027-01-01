import { DBOS } from '@dbos-inc/dbos-sdk'
import { UsersDB } from '@girae/database/users'
import { DRAWS_PER_HOUR } from '@girae/database/constants'
import { EconomyDB } from '@girae/database/economy'
import { StorefrontDB } from '@girae/database/storefront'
import { CardsDB } from '@girae/database/cards'
import { VanitiesDB } from '@girae/database/vanities'
import { AuctionsDB } from '@girae/database/auctions'
import { DiscotecaDB } from '@girae/database/discoteca'
import { LiveDB } from '@girae/database/live'
import { NotificationsDB } from '@girae/database/notifications'
import { PlayerSessionsDB } from '@girae/database/playerSessions'
import { ReportsDB } from '@girae/database/reports'
import { ChatDB } from '@girae/database/chat'
import { WantedDB } from '@girae/database/wanted'
import { WebAccountsDB } from '@girae/database/webAccounts'
import { error, info } from '@girae/common/logger'
import { announceNewSubcategory, announceNewCardsGroup, groupCardsBySubcategory } from './services/cards/contentAnnouncements'
import { announceNewVanityItems } from './services/vanity/vanityAnnouncements'
import { announceNewArtist, announceNewEntriesGroup, groupEntriesByArtist } from './services/discoteca/discotecaAnnouncements'
import { sendWishesOnSale } from './services/cards/storeAlert'
import { sendDrawsFull } from './services/gacha/drawsAlert'
import { announceWanted } from './services/cards/wanted'
import { deleteOldDbosRecords } from './services/dbosMaintenance'
import { drainAuctionOutboxes } from './services/auctions/notifications'
import { drainTradeOutboxes, matchListings } from './services/trade/market'
import { drainAscensions } from './services/prestige/ascension'
import { sendWebDecisions } from './services/users/webAccounts'

const ANNOUNCEMENT_LOOKBACK_MS = 60 * 60 * 1000

// one that always fails would stop everything after it, every minute, until someone noticed
export const attempt = (what: string, run: () => Promise<void>) => run().catch(e => error('cron', `${what} failed: ${e}`))

export class CronJobs {
  @DBOS.workflow()
  static async runMidnightReset(schedTime: Date) {
    info('cron', `Running midnight reset for ${schedTime.toISOString()}`)
    await UsersDB.resetMidnightStats()
    await PlayerSessionsDB.deleteExpired()
    await WebAccountsDB.purge()
    await NotificationsDB.purge()
    await ReportsDB.purge()
    await ChatDB.purge()
    await LiveDB.purge()
  }

  @DBOS.workflow()
  static async runHourlyDrawDecay(schedTime: Date) {
    info('cron', `Running hourly draw decay for ${schedTime.toISOString()}`)
    const full = await UsersDB.decrementUsedDraws(DRAWS_PER_HOUR)
    await EconomyDB.syncAllocations()
    await sendDrawsFull(full)
  }

  @DBOS.workflow()
  static async runStorefrontRefresh(schedTime: Date) {
    info('cron', `Running storefront refresh for ${schedTime.toISOString()}`)
    await StorefrontDB.refresh()
    await CronJobs.announceNewContent(schedTime)
    // one of the runs is at 3 in the morning in brazil
    await sendWishesOnSale(schedTime.getUTCHours() !== 6)
  }

  // piggybacks on the storefront-refresh 6h tick (see 04-dbos.md) rather than registering a second schedule.
  static async announceNewContent(schedTime: Date) {
    const chatId = process.env.ANNOUNCEMENT_CHAT_ID
    if (!chatId) return // optional infra, degrades gracefully like Ditto/S3/Mistral

    const threadId = process.env.ANNOUNCEMENT_THREAD_ID
    // schedTime, not `new Date()` - stays deterministic across a DBOS replay of this workflow.
    const cutoff = new Date(schedTime.getTime() - ANNOUNCEMENT_LOOKBACK_MS)

    const newSubcategories = await CardsDB.claimUnannouncedSubcategories(cutoff)
    for (const subcategory of newSubcategories) {
      await announceNewSubcategory(chatId, threadId, subcategory)
    }

    const newCards = await CardsDB.claimUnannouncedCards(cutoff)
    for (const group of groupCardsBySubcategory(newCards)) {
      await announceNewCardsGroup(chatId, threadId, group, schedTime)
    }

    for (const type of ['background', 'sticker'] as const) {
      const claimed = await VanitiesDB.claimUnannouncedStoreItems(type, schedTime, cutoff)
      if (claimed.length > 0) await announceNewVanityItems(chatId, threadId, type, schedTime)
    }

    const newArtists = await DiscotecaDB.claimUnannouncedArtists(cutoff)
    for (const artist of newArtists) {
      await announceNewArtist(chatId, threadId, artist)
    }

    const newEntries = await DiscotecaDB.claimUnannouncedEntries(cutoff)
    for (const group of groupEntriesByArtist(newEntries)) {
      await announceNewEntriesGroup(chatId, threadId, group, schedTime)
    }
  }

  @DBOS.workflow()
  static async runAuctionSweep(schedTime: Date) {
    await AuctionsDB.sweepExpiredAuctions(schedTime)
    await attempt('auction messages', () => drainAuctionOutboxes())
    await attempt('trade messages', () => drainTradeOutboxes())
    await attempt('ascensions', () => drainAscensions())
    await attempt('web account emails', () => sendWebDecisions())
  }

  // at noon in brazil, because the messages make a sound
  @DBOS.workflow()
  static async runTradeMatches(_schedTime: Date) {
    await matchListings()
  }

  // tries every hour of monday, so a bot that was down at midnight still picks. the runs after the first find the week taken
  @DBOS.workflow()
  static async runWantedCard(schedTime: Date) {
    const wanted = await WantedDB.pick(schedTime)
    const chatId = process.env.ANNOUNCEMENT_CHAT_ID
    if (wanted && chatId) await announceWanted(chatId, process.env.ANNOUNCEMENT_THREAD_ID, wanted)
  }

  @DBOS.workflow()
  static async runDbosSystemDbCleanup(schedTime: Date) {
    await deleteOldDbosRecords(schedTime)
  }
}
