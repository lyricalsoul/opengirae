import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { getBotUsername } from '../../services/botInfo'
import type { IncomingCommand } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'

export default class InventoryLinkCommand extends Command {
  static override info = {
    name: 'inv',
    ...commandText('inv'),
    aliases: ['inventario', 'inventory'],
  }

  static override async execute(ctx: IncomingCommand) {
    await reply(ctx, fill(repliesIn(ctx.locale).t.store.inventoryLink, { url: `https://t.me/${await getBotUsername()}/inventory` }))
  }
}
