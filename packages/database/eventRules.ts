// an event is a category with a start and an end. pure, the website uses it too
export type EventState = 'scheduled' | 'active' | 'ended'

export const EVENT_COLLECTIONS_ON_DRAW = 3

export function eventState({ eventStartsAt, eventEndsAt }: { eventStartsAt: Date | null; eventEndsAt: Date | null }, now = new Date()): EventState | undefined {
  if (!eventStartsAt || !eventEndsAt) return undefined
  return now < eventStartsAt ? 'scheduled' : now < eventEndsAt ? 'active' : 'ended'
}

export const isUnrevealed = ({ eventVisibleFrom }: { eventVisibleFrom: Date | null }, now = new Date()) => !!eventVisibleFrom && now < eventVisibleFrom
