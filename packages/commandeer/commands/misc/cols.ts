import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { getBotUsername } from '../../services/botInfo'
import type { IncomingCommand } from '@girae/common/commands/types'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class ColsLinkCommand extends Command {
  static override info = {
    name: 'cols',
    ...commandText('cols'),
    aliases: ['progresso', 'progress'],
  }

  static override async execute(ctx: IncomingCommand) {
    const botUsername = await getBotUsername()
    await reply(ctx, `[${repliesIn(ctx.locale).t.cards.link.progress}](https://t.me/${botUsername}/cols)`)
  }
}
