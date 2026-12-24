import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand } from '@girae/common/commands/types'
import { donateCollection, cardDonation } from '../../services/donations/donate'
import { cardLabel } from '../../services/labels'
import { commandText } from '../../services/commandText'

export default class DoarCatCommand extends Command {
  static override info = {
    name: 'doarcat',
    ...commandText('doarcat'),
    aliases: ['doarcategoria', 'doarctg'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'category', type: CommandArgumentType.CATEGORY },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; category: NonNullable<Awaited<ReturnType<typeof CardsDB.getCategory>>> }) {
    const { id, name } = args.category
    await donateCollection(ctx, cardDonation, DoarCatCommand.info, args.target, { id, name, isCategory: true }, async donorId =>
      (await CardsDB.getUserOwnedCards(donorId)).filter(c => c.categoryId === id).map(c => ({ id: c.id, label: cardLabel(c), count: c.ownedCount })))
  }
}
