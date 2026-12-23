import { Command, CommandArgument, CommandArgumentType, Subcommand } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { cativeiroEligibilityGuard, validateCustomEmoji } from '../../services/cards/cativeiro'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText, subText } from '../../services/commandText'

type CardDetails = NonNullable<Awaited<ReturnType<typeof CardsDB.getCardWithDetails>>>

export default class EmojicardCommand extends Command {
  static override info = {
    name: 'emojicard',
    ...commandText('emojicard'),
  }

  @CommandArgument([
    { name: 'card', type: CommandArgumentType.CARD, guard: cativeiroEligibilityGuard },
    { name: 'emoji', type: CommandArgumentType.EMOJI, guard: validateCustomEmoji },
  ])
  static override async execute(ctx: IncomingCommand, args: { card: CardDetails; emoji: string }) {
    const { t } = repliesIn(ctx.locale)
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const emoji = args.emoji.trim()
    const result = await CardsDB.setUserCardCustomEmoji(user.id, args.card.id, emoji)
    if (!result.ok) {
      await reply(ctx, t.cativeiro.emoji.lostCopies)
      return
    }

    await reply(ctx, fill(t.cativeiro.emoji.done, { card: `${emoji} \`${args.card.id}\`. **${escapeMarkdown(args.card.name)}**` }))
  }

  @Subcommand({ name: 'remover', description: subText('emojicard', 'remover') })
  @CommandArgument([{ name: 'card', type: CommandArgumentType.CARD }])
  static async remover(ctx: IncomingCommand, args: { card: CardDetails }) {
    const { t } = repliesIn(ctx.locale)
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const result = await CardsDB.clearUserCardCustomEmoji(user.id, args.card.id)
    if (!result.ok) {
      await reply(ctx, t.cativeiro.emoji.notOwned)
      return
    }

    await reply(ctx, fill(t.cativeiro.emoji.removed, { card: `\`${args.card.id}\`. **${escapeMarkdown(args.card.name)}**` }))
  }
}
