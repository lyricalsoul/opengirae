import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand } from '@girae/common/commands/types'
import { donateCollection, cardDonation } from '../../services/donations/donate'
import { cardLabel } from '../../services/labels'
import { commandText } from '../../services/commandText'

export default class DoarClcCommand extends Command {
  static override info = {
    name: 'doarclc',
    ...commandText('doarclc'),
    aliases: ['doarcolecao', 'doarsub'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'subcategory', type: CommandArgumentType.SUBCATEGORY },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; subcategory: NonNullable<Awaited<ReturnType<typeof CardsDB.getSubcategory>>> }) {
    await donateCollection(ctx, cardDonation, DoarClcCommand.info, args.target, args.subcategory, async donorId =>
      (await CardsDB.getCardsInSubcategoryForUser(args.subcategory.id, donorId)).map(i => ({ id: i.id, label: cardLabel(i), count: i.ownedCount })))
  }
}
