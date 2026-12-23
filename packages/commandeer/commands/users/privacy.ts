import { Command } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { togglePrivacyMode } from '../../services/users/privacyToggle'
import { commandText } from '../../services/commandText'

export default class PrivacyCommand extends Command {
  static override info = {
    name: 'privacy',
    ...commandText('privacy'),
    aliases: ['privacidade'],
  }

  static override async execute(ctx: IncomingCommand) {
    await togglePrivacyMode(ctx)
  }
}
