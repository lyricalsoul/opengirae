// telegram limits each chat on its own. when one has to wait, what comes after for it would only be refused too, and asking anyway makes the wait longer
const until = new Map<string, number>()

// a click's answer has no chat, and is never the reason
export const pause = (chatId: string, seconds: number, now = Date.now()) => {
  if (chatId) until.set(chatId, Math.max(until.get(chatId) ?? 0, now + seconds * 1000))
}

// when it can be tried again. undefined: now
export function pausedUntil(chatId: string, now = Date.now()): number | undefined {
  const end = until.get(chatId)
  if (end === undefined || end > now) return end
  until.delete(chatId)
}
