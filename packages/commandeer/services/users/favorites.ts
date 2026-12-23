import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

interface Favorite<T> {
  what: 'card' | 'album' | 'single'
  name: string
  // what the user has of it; nullish or zero copies means they can't pick it
  owned: (userId: number) => Promise<T | null | undefined>
  save: (userId: number) => Promise<unknown>
  photoUrl: (owned: T) => string | null | undefined
}

// the body of /favcard, /favalbum and /favsingle. true once it is saved
export async function setFavorite<T extends { count: number }>(ctx: IncomingCommand, { what, name, owned, save, photoUrl }: Favorite<T>): Promise<boolean> {
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return false
  const texts = repliesIn(ctx.locale).t.profile.favorite[what]

  const row = await owned(user.id)
  if (!row || row.count <= 0) {
    await reply(ctx, texts.missing)
    return false
  }
  await save(user.id)
  await reply(ctx, { content: fill(texts.done, { name: escapeMarkdown(name) }), photoUrl: photoUrl(row) ?? undefined })
  return true
}
