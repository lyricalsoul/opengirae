import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import { uploadCardImage, isAnimatedCardMedia } from '../../services/cards/cardImage'
import { uploadFromUrl } from '@girae/common/utilities/storage'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { updateImage } from '../../services/staffImage'

export default class AddImageCardCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'addimgcard',
    description: 'Define a imagem de um card (staff)',
    usage: '/addimgcard <ID do card>',
    aliases: ['setimage', 'setimg']
  }

  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD }])
  static override async execute(ctx: IncomingCommand, args: { card: NonNullable<Awaited<ReturnType<typeof CardsDB.getCardWithDetails>>> }) {
    await updateImage(ctx, {
      upload: photoUrl => isAnimatedCardMedia(ctx) ? uploadFromUrl(photoUrl, 'cards') : uploadCardImage(photoUrl),
      save: imageUrl => CardsDB.updateCard(args.card.id, { imageUrl }),
      audit: ['card.imageUpdate', { cardId: args.card.id, name: args.card.name }],
      done: `🃏 Imagem do card **${escapeMarkdown(args.card.name)}** atualizada.`,
    })
  }
}
