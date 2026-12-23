import { error } from "@girae/common/logger"
import { reply } from "@girae/common/dbos/messaging"
import { getUserByPlatformAccountCached } from "@girae/common/cache/users"
import type { IncomingCommand } from "@girae/common/commands/types"

type Guard = (cmd: IncomingCommand) => Promise<boolean>

export const STAFF_GROUP_CHAT_ID = '-1004377125716'

export const guards: Record<string, Guard> = {
  isAdmin: async (cmd) => {
    if (cmd.message.chat.id == STAFF_GROUP_CHAT_ID) return true

    const user = await getUserByPlatformAccountCached(cmd.message.platform, cmd.message.author.id)
    if (!user?.isAdmin) {
      return false
    }
    return true
  },
  isSpecial: async (cmd) => {
    const user = await getUserByPlatformAccountCached(cmd.message.platform, cmd.message.author.id)
    return !!user?.specialUser
  },
  // unlike isAdmin, ignores the isAdmin flag entirely - only the physical staff chat passes.
  staffGroupOnly: async (cmd) => cmd.message.chat.id == STAFF_GROUP_CHAT_ID,
}

export async function passesGuards(guardNames: string[], cmd: IncomingCommand): Promise<boolean> {
  for (const name of guardNames) {
    const guard = guards[name]
    if (!guard) {
      error('commandeer', `/${cmd.name} declares an unknown guard "${name}", denying`)
      return false
    }
    if (!(await guard(cmd))) return false
  }
  return true
}
