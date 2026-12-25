import { Command, CommandArgument, CommandArgumentType, Subcommand } from '@girae/common/commands'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardCativeiro, cativeiroEligibilityGuard, changeEmoji, validateCustomEmoji, type Customizable } from '../../services/cards/cativeiro'
import { commandText, subText } from '../../services/commandText'

export default class EmojicardCommand extends Command {
  static override info = {
    name: 'emojicard',
    ...commandText('emojicard'),
    discordEntrypointName: 'mudar',
  }

  @CommandArgument([
    { name: 'card', type: CommandArgumentType.CARD, guard: cativeiroEligibilityGuard(cardCativeiro) },
    { name: 'emoji', type: CommandArgumentType.EMOJI, guard: validateCustomEmoji },
  ])
  static override async execute(ctx: IncomingCommand, args: { card: Customizable; emoji: string }) {
    await changeEmoji(ctx, cardCativeiro, args.card, args.emoji)
  }

  @Subcommand({ name: 'remover', description: subText('emojicard', 'remover') })
  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD }])
  static async remover(ctx: IncomingCommand, args: { card: Customizable }) {
    await changeEmoji(ctx, cardCativeiro, args.card, null)
  }
}
