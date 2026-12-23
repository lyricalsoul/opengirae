import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { VanitiesDB } from '@girae/database/vanities'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { updateImage } from '../../services/staffImage'

export default class AddImageStickerCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'addimgsticker',
    description: 'Define a imagem de um sticker de perfil (staff)',
    usage: '/addimgsticker <ID do sticker>',
    aliases: ['setimagesticker', 'setimgsticker']
  }

  @CommandArgument([{ name: 'item', type: CommandArgumentType.VANITY_ITEM, vanityType: 'sticker', showBasePrice: true }])
  static override async execute(ctx: IncomingCommand, args: { item: NonNullable<Awaited<ReturnType<typeof VanitiesDB.getStoreItemById>>> }) {
    await updateImage(ctx, {
      upload: 'stickers',
      save: imageUrl => VanitiesDB.updateStoreItem(args.item.id, { itemURL: imageUrl }),
      audit: ['vanity.sticker.imageUpdate', { itemId: args.item.id, title: args.item.title }],
      done: `🛍 Imagem do sticker **${escapeMarkdown(args.item.title)}** atualizada.`,
    })
  }
}
