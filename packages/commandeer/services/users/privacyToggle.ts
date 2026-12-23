import { reply } from '@girae/common/dbos/messaging'
import { repliesIn } from '@girae/common/replies'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'

export async function togglePrivacyMode(ctx: IncomingCommand): Promise<void> {
  const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!user) return

  const next = !user.privacyMode
  await UsersDB.setPrivacyMode(user.id, next)
  const { t } = repliesIn(ctx.locale)
  await reply(ctx, next ? t.profile.privacyOn : t.profile.privacyOff)
}
