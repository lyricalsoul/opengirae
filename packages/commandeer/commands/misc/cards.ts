import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { getBotUsername } from '../../services/botInfo'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class CardsLinkCommand extends Command {
  static override info = {
    name: 'cards',
    ...commandText('cards'),
  }

  static override async execute(ctx: IncomingCommand) {
    const { t } = repliesIn(ctx.locale)
    const botUsername = await getBotUsername()
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const replyToId = ctx.message.replyTo?.author.id
    if (!replyToId) {
      await reply(ctx, `[${t.cards.link.yours}](https://t.me/${botUsername}/cards?startapp=${viewer.id})`)
      return
    }

    const target = await UsersDB.getUserByPlatformAccount(ctx.message.platform, replyToId)
    if (!target) {
      await reply(ctx, t.cards.link.neverUsed)
      return
    }
    if (!UsersDB.isViewable(viewer.id, target)) {
      await reply(ctx, t.cards.link.private)
      return
    }

    await reply(ctx, `[${fill(t.cards.link.theirs, { name: escapeMarkdown(target.displayName) })}](https://t.me/${botUsername}/cards?startapp=${target.id})`)
  }
}
