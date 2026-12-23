import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { AuditDB } from '@girae/database/audit'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { showDonationHistory } from '../../services/donations/history'
import { TYPE_EMOJI } from '../../services/labels'

// page only applies once both users are given, so it can't be confused with a 2nd USER_MENTION.
export default class DoacoesDiscoCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'doacoesdisco',
    description: 'Doações de Discoteca que um usuário recebeu/mandou (5+5 mais recentes), ou todas as doações entre dois usuários específicos (staff)',
    usage: '/doacoesdisco @usuário|ID [@usuário2|ID2 [página]] (ou em resposta ao usuário)',
  }

  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'target2', type: CommandArgumentType.USER_MENTION, nullable: true },
    { name: 'page', type: CommandArgumentType.NUMBER, nullable: true, description: 'página (só junto com o segundo usuário)' },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; target2?: string; page?: number }) {
    await showDonationHistory(ctx, {
      command: 'doacoesdisco',
      cancelCommand: 'doacaocancelardisco',
      of: ' da Discoteca',
      load: AuditDB.getDiscotecaDonationHistory,
      donated: ({ action, artistName, entries }) => action === 'discoteca.doarclc'
        ? { all: `Discografia inteira de **${escapeMarkdown(artistName ?? 'artista removido')}** (${entries.length} ${entries.length === 1 ? 'item' : 'itens'})` }
        : { items: entries.map(e => `${TYPE_EMOJI[e.type]} ${escapeMarkdown(e.name)}${e.count > 1 ? ` (${e.count}x)` : ''}`) },
    }, args)
  }
}
