import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { error } from '@girae/common/logger'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { AuditDB } from '@girae/database/audit'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'

export default class SyncCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'sync',
    description: 'Atualiza a lista de comandos no Telegram e no Discord (staff)',
    usage: '/sync',
    aliases: ['sincronizar'],
  }

  static override async execute(ctx: IncomingCommand) {
    // imported here because it needs the command loader, which waits for this file
    const { syncDiscordCommands, syncTelegramCommands } = await import('../../services/syncCommands')
    const report = async (platform: string, sync: () => Promise<number>) => {
      try {
        return `✅ ${platform}: **${await sync()}** comandos`
      } catch (e) {
        // discord explains itself in cause.body. never log the whole error: telegram's address has the token in it
        const { message, cause } = e as { message: string; cause?: { body?: unknown } }
        const reason = cause?.body ? JSON.stringify(cause.body).slice(0, 500) : message
        error('commandeer', `/sync failed on ${platform}: ${reason}`)
        return `❌ ${platform}: ${escapeMarkdown(reason)}`
      }
    }
    const lines = await Promise.all([report('Telegram', syncTelegramCommands), report('Discord', syncDiscordCommands)])

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (user) await AuditDB.log(user.id, 'commands.sync', {})
    await reply(ctx, lines.join('\n'))
  }
}
