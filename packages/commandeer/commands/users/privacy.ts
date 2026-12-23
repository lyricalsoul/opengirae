import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { togglePrivacyMode } from '../../services/users/privacyToggle'

export default class PrivacyCommand extends Command {
  static override info = {
    name: 'privacy',
    description: 'Liga ou desliga o modo privado, que esconde seu perfil, cards e lista de desejos',
    usage: '/privacy',
    aliases: ['privacidade'],
  }

  static override async execute(ctx: IncomingCommand) {
    await togglePrivacyMode(ctx)
  }
}
