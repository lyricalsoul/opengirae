import { Command, CommandArgument, CommandArgumentType, Subcommand } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discoCativeiro, cativeiroEligibilityGuard, changeEmoji, validateCustomEmoji, type Customizable } from '../../services/cards/cativeiro'
import { commandText, subText } from '../../services/commandText'

export default class EmojidiscoCommand extends Command {
  static override info = {
    name: 'emojidisco',
    ...commandText('emojidisco'),
    discordEntrypointName: 'mudar',
  }

  @CommandArgument([
    { name: 'entry', type: CommandArgumentType.DISCOTECA_ENTRY, guard: cativeiroEligibilityGuard(discoCativeiro) },
    { name: 'emoji', type: CommandArgumentType.EMOJI, guard: validateCustomEmoji },
  ])
  static override async execute(ctx: IncomingCommand, args: { entry: Customizable; emoji: string }) {
    await changeEmoji(ctx, discoCativeiro, args.entry, args.emoji)
  }

  @Subcommand({ name: 'remover', description: subText('emojidisco', 'remover') })
  @CommandArgument([{ name: 'entry', type: CommandArgumentType.DISCOTECA_ENTRY }])
  static async remover(ctx: IncomingCommand, args: { entry: Customizable }) {
    await changeEmoji(ctx, discoCativeiro, args.entry, null)
  }
}
