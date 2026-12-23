import { UsersDB } from '@girae/database/users'
import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'

// the staff member and the player a staff command is about. null = already replied
export async function resolveStaffAndTarget(ctx: IncomingCommand, targetPlatformId: string) {
  const platform = ctx.message.platform

  const staff = await UsersDB.getUserByPlatformAccount(platform, ctx.message.author.id)
  if (!staff) return null

  const target = await UsersDB.getUserByPlatformAccount(platform, targetPlatformId)
  if (!target) {
    await reply(ctx, 'Não encontrei esse usuário. Ele já usou a bot?')
    return null
  }

  return { staff, target }
}

const MAX_AMOUNT = 2_000_000_000

// what every subcommand of /dar and /tirar checks. null = already replied
export async function resolveGrant(ctx: IncomingCommand, emoji: string, { amount, target }: { amount: number; target: string }) {
  if (Number.isInteger(amount) && amount > 0 && amount <= MAX_AMOUNT) return resolveStaffAndTarget(ctx, target)
  await reply(ctx, `${emoji} A quantidade tem que ser um número inteiro maior que zero.`)
  return null
}
