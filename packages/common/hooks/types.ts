import type { Platform } from '../commands/types'

export interface CompletedSubcategory {
  subcategoryId: number
  subcategoryName: string
  coinsAwarded: number
}

// fired when a user's owned count for a card goes up; completedSubcategories is already resolved by the *DB call that granted the card.
export interface CardsNewEvent {
  userId: number
  cardId: number
  previousCount: number
  newCount: number
  telegramId: string
  displayName: string
  platform: Platform
  completedSubcategories?: CompletedSubcategory[]
}

// the same for an album or single
export interface DiscoNewEvent extends Omit<CardsNewEvent, 'cardId' | 'completedSubcategories'> {
  entryId: number
}

export interface HookEventMap {
  'cards:new': CardsNewEvent
  'disco:new': DiscoNewEvent
}

export type HookEventName = keyof HookEventMap
