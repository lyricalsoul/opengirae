import { CardsDB } from '@girae/database/cards'
import { WantedDB } from '@girae/database/wanted'
import { reply } from '@girae/common/dbos/messaging'
import { repliesIn, type Replies } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { cardLabel } from '../labels'
import { buildCtx } from '../syntheticCtx'
import { ANNOUNCEMENT_AUTHOR_ID, ANNOUNCEMENT_AUTHOR_NAME } from './contentAnnouncements'

const MINUTE_MS = 60_000

function timeLeft({ t, pick }: Replies, endsAt: Date): string {
  const minutes = Math.max(1, Math.floor((endsAt.getTime() - Date.now()) / MINUTE_MS))
  const [forms, count] = minutes >= 24 * 60 ? [t.daily.days, Math.floor(minutes / (24 * 60))] as const
    : minutes >= 60 ? [t.daily.hours, Math.floor(minutes / 60)] as const
    : [t.daily.minutes, minutes] as const
  return fill(pick(forms, count), { count })
}

// what /procurase and the monday announcement have in common
export async function wantedPoster(say: Replies, wanted: { cardId: number; reward: number; endsAt: Date }) {
  const card = await CardsDB.getCardWithDetails(wanted.cardId)
  if (!card) return null
  const content = `${say.t.wanted.title}

${cardLabel(card)}
${card.categoryEmoji ?? '📁'} _${escapeMarkdown(card.subcategoryName ?? '?')}_

${fill(say.t.wanted.reward, { coins: say.num(wanted.reward) })}
${fill(say.t.wanted.timeLeft, { time: timeLeft(say, wanted.endsAt) })}`
  return { card, content, photoUrl: card.imageUrl ?? undefined }
}

// '' unless one of these cards is wanted and this player can still hand it in
export async function wantedLine(say: Replies, userId: number, drawn: { id: number; name: string }[]): Promise<string> {
  const wanted = await WantedDB.getOpen(userId)
  const card = wanted && !wanted.claimed && wanted.funded && drawn.find(c => c.id === wanted.cardId)
  return card ? fill(say.t.wanted.drawn, { name: escapeMarkdown(card.name), coins: say.num(wanted.reward) }) : ''
}

export async function announceWanted(chatId: string, threadId: string | undefined, wanted: { cardId: number; reward: number; endsAt: Date }) {
  const say = repliesIn('pt')
  const poster = await wantedPoster(say, wanted)
  if (!poster) return
  await reply(buildCtx('telegram', ANNOUNCEMENT_AUTHOR_ID, ANNOUNCEMENT_AUTHOR_NAME, chatId, threadId), {
    content: `${poster.content}\n\n${say.t.wanted.announcement}`,
    photoUrl: poster.photoUrl,
  })
}
