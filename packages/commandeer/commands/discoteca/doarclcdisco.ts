import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { DiscotecaDB } from '@girae/database/discoteca'
import type { IncomingCommand } from '@girae/common/commands/types'
import { donateCollection, discotecaDonation } from '../../services/donations/donate'
import { entryLabel } from '../../services/labels'
import { commandText } from '../../services/commandText'

export default class DoarClcDiscoCommand extends Command {
  static override info = {
    name: 'doarclcdisco',
    ...commandText('doarclcdisco'),
    aliases: ['doarartistadisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'artist', type: CommandArgumentType.DISCOTECA_ARTIST },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; artist: NonNullable<Awaited<ReturnType<typeof DiscotecaDB.getArtist>>> }) {
    await donateCollection(ctx, discotecaDonation, DoarClcDiscoCommand.info, args.target, args.artist, async donorId =>
      (await DiscotecaDB.getEntriesForArtist(args.artist.id, donorId)).map(i => ({ id: i.id, label: entryLabel(i), count: i.ownedCount })))
  }
}
