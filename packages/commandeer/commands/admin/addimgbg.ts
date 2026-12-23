import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { VanitiesDB } from '@girae/database/vanities'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { updateImage } from '../../services/staffImage'

export default class AddImageBackgroundCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'addimgbg',
    description: 'Define a imagem de um papel de parede de perfil (staff)',
    usage: '/addimgbg <ID do papel de parede>',
    aliases: ['setimagebg', 'setimgbg']
  }

  @CommandArgument([{ name: 'item', type: CommandArgumentType.VANITY_ITEM, vanityType: 'background', showBasePrice: true }])
  static override async execute(ctx: IncomingCommand, args: { item: NonNullable<Awaited<ReturnType<typeof VanitiesDB.getStoreItemById>>> }) {
    await updateImage(ctx, {
      upload: 'backgrounds',
      save: imageUrl => VanitiesDB.updateStoreItem(args.item.id, { itemURL: imageUrl }),
      audit: ['vanity.background.imageUpdate', { itemId: args.item.id, title: args.item.title }],
      done: `🛍 Imagem do papel de parede **${escapeMarkdown(args.item.title)}** atualizada.`,
    })
  }
}
