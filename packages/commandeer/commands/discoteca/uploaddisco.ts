import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { repliesIn } from '@girae/common/replies'
import { cativeiroEligibilityGuard, discoCativeiro, uploadMedia } from '../../services/cards/cativeiro'
import { commandText } from '../../services/commandText'
import type { EntryDetails } from './disco'

const hasEnough = cativeiroEligibilityGuard(discoCativeiro)
// a single is sent as audio, which has no room for another picture
const albumGuard = (entry: EntryDetails, ctx: IncomingCommand) =>
  entry.type === 'single' ? repliesIn(ctx.locale).t.cativeiro.onlyAlbums : hasEnough(entry, ctx)

export default class UploaddiscoCommand extends Command {
  static override info = {
    name: 'uploaddisco',
    ...commandText('uploaddisco'),
  }

  @CommandArgument([{ name: 'entry', type: CommandArgumentType.DISCOTECA_ENTRY, guard: albumGuard, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { entry?: EntryDetails }) {
    await uploadMedia(ctx, discoCativeiro, args.entry)
  }
}
