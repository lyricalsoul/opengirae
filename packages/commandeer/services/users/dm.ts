import { UsersDB } from '@girae/database/users'
import { reply, type MessageReply } from '@girae/common/dbos/messaging'
import { repliesFor, type Replies } from '@girae/common/replies'
import { buildCtx } from '../syntheticCtx'
import type { Platform } from '@girae/common/commands/types'

// a user can be linked on both platforms - DM whichever one they're actually reachable on, telegram first, in the language they use there. false when they have no linked account to message.
export async function dmUser(userId: number, content: (say: Replies) => MessageReply): Promise<boolean> {
  for (const platform of ['telegram', 'discord'] as Platform[]) {
    const platformId = await UsersDB.getPlatformIdForUser(userId, platform)
    if (!platformId) continue
    const user = await UsersDB.getUserById(userId)
    await reply(buildCtx(platform, platformId, user?.displayName ?? '?', platformId), content(await repliesFor(platform, platformId)))
    return true
  }
  return false
}
