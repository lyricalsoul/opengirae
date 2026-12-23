import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { getBotUsername } from '../../services/botInfo'
import type { IncomingCommand } from '@girae/common/commands/types'

export default class ColsLinkCommand extends Command {
  static override info = {
    name: 'cols',
    description: 'Abre o progresso das suas coleções no mini app',
    usage: '/cols',
    aliases: ['progresso', 'progress'],
  }

  static override async execute(ctx: IncomingCommand) {
    const botUsername = await getBotUsername()
    await reply(ctx, `[Veja seu progresso aqui](https://t.me/${botUsername}/cols)`)
  }
}
