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

export async function dmUser(userId: number, content: (say: Replies, platform: Platform) => MessageReply | Promise<MessageReply>): Promise<boolean> {
  const dm = await dmCtx(userId)
  if (!dm) return false
  await reply(dm.ctx, await content(dm.say, dm.ctx.message.platform))
  return true
}
