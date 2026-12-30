import { NotificationsDB, type Notice } from '@girae/database/notifications'
import { UsersDB } from '@girae/database/users'
import { reply, type MessageReply } from '@girae/common/dbos/messaging'
import { repliesFor, type Replies } from '@girae/common/replies'
import { buildCtx } from '../syntheticCtx'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'

// a user can be linked on both platforms - DM whichever one they're actually reachable on, telegram first, in the language they use there. undefined when they have no linked account to message.
export async function dmCtx(userId: number): Promise<{ ctx: IncomingCommand; say: Replies } | undefined> {
  for (const platform of ['telegram', 'discord'] as Platform[]) {
    const platformId = await UsersDB.getPlatformIdForUser(userId, platform)
    if (!platformId) continue
    const user = await UsersDB.getUserById(userId)
    const say = await repliesFor(platform, platformId)
    return { ctx: { ...buildCtx(platform, platformId, user?.displayName ?? '?', platformId), locale: say.locale }, say }
  }
}

// the picture of a notice
export const oneItem = (what: 'cards' | 'disco', id: number) => what === 'cards' ? { cardId: id } : { entryId: id }

// where cards:new and disco:new tell a player about it. without a chat it is only the list on the site, see tests/users/notices.test.ts
export async function hookTarget(userId: number): Promise<{ id: string; name: string; platform: Platform }> {
  const dm = await dmCtx(userId)
  return dm ? { ...dm.ctx.message.author, platform: dm.ctx.message.platform } : { id: '', name: '', platform: 'web' }
}

// every private message also goes to the player's list on the site. 'saved': whatever caused it already put it there
export async function dmUser(userId: number, notice: Notice | 'saved', content: (say: Replies, platform: Platform) => MessageReply | Promise<MessageReply>): Promise<boolean> {
  if (notice !== 'saved') await NotificationsDB.add(userId, notice)
  const dm = await dmCtx(userId)
  if (!dm) return false
  await reply(dm.ctx, await content(dm.say, dm.ctx.message.platform))
  return true
}
