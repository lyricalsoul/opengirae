import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { AuditDB } from '@girae/database/audit'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { showDonationHistory } from '../../services/donations/history'

// page only applies once both users are given, so it can't be confused with a 2nd USER_MENTION.
export default class DoacoesCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'doacoes',
    description: 'Doações que um usuário recebeu/mandou (5+5 mais recentes), ou todas as doações entre dois usuários específicos (staff)',
    usage: '/doacoes @usuário|ID [@usuário2|ID2 [página]] (ou em resposta ao usuário)',
  }

  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'target2', type: CommandArgumentType.USER_MENTION, nullable: true },
    { name: 'page', type: CommandArgumentType.NUMBER, nullable: true, description: 'página (só junto com o segundo usuário)' },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; target2?: string; page?: number }) {
    await showDonationHistory(ctx, {
      command: 'doacoes',
      cancelCommand: 'doacaocancelar',
      of: '',
      load: AuditDB.getDonationHistory,
      donated: ({ action, subcategoryName, cards }) => action === 'card.doarclc'
        ? { all: `Coleção inteira **${escapeMarkdown(subcategoryName ?? 'coleção removida')}** (${cards.length} card${cards.length === 1 ? '' : 's'})` }
        : { items: cards.map(c => `${c.rarityEmoji} ${escapeMarkdown(c.name)}${c.count > 1 ? ` (${c.count}x)` : ''}`) },
    }, args)
  }
}
