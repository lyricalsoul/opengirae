import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { setFavorite } from '../../services/users/favorites'
import { commandText } from '../../services/commandText'

type CardDetails = NonNullable<Awaited<ReturnType<typeof CardsDB.getCardWithDetails>>>

export default class FavCardCommand extends Command {
  static override info = {
    name: 'favcard',
    ...commandText('favcard'),
    aliases: ['fav', 'favorito', 'favorite'],
  }

  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD, description: 'ID ou nome do personagem' }])
  static override async execute(ctx: IncomingCommand, args: { card: CardDetails }) {
    const { card } = args
    await setFavorite(ctx, {
      what: 'card', name: card.name,
      owned: userId => CardsDB.getUserCard(userId, card.id),
      save: userId => UsersDB.setFavoriteCard(userId, card.id),
      photoUrl: owned => owned.customMediaUrl ?? card.imageUrl,
    })
  }
}
