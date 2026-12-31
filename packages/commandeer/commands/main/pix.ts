import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { UsersDB } from '@girae/database/users'
import { BlocksDB } from '@girae/database/blocks'
import { MIN_PIX_COINS } from '@girae/database/constants'
import { AuditDB } from '@girae/database/audit'
import { NotificationsDB } from '@girae/database/notifications'
import { reply } from '@girae/common/dbos/messaging'
import { buildCtx } from '../../services/syntheticCtx'
import { confirmByAuthor } from '../../services/prompts'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { replyUsage, commandText } from '../../services/commandText'

const CONFIRM_EVENT = 'pix:confirm'

export default class PixCommand extends Command {
  static override info = {
    name: 'pix',
    ...commandText('pix'),
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([
    { name: 'target', type: CommandArgumentType.USER_MENTION },
    { name: 'amountRaw', type: CommandArgumentType.STRING, nullable: true },
  ])
  static override async execute(ctx: IncomingCommand, args: { target: string; amountRaw?: string }) {
    const { t, num } = repliesIn(ctx.locale)
    if (!args.amountRaw) {
      await replyUsage(ctx, PixCommand.info)
      return
    }

    if (args.target === ctx.message.author.id) {
      await reply(ctx, t.pix.toYourself)
      return
    }

    const platform = ctx.message.platform
    const sender = await UsersDB.getUserByPlatformAccount(platform, ctx.message.author.id)
    if (!sender) return
    if (sender.isBanned) {
      await reply(ctx, t.pix.banned)
      return
    }

    const recipient = await UsersDB.getUserByPlatformAccount(platform, args.target)
    if (!recipient || recipient.isBanned) {
      await reply(ctx, t.pix.declined)
      return
    }

    if (await BlocksDB.areBlocked(sender.id, recipient.id)) {
      await reply(ctx, t.common.unreachable)
      return
    }

    const trimmed = args.amountRaw.trim()
    let amount: number
    if (trimmed === '*') {
      amount = sender.coins
    } else {
      if (/^-?\d+\.\d+$/.test(trimmed)) {
        await reply(ctx, t.pix.cancelled)
        return
      }
      if (!/^-?\d+$/.test(trimmed)) {
        await replyUsage(ctx, PixCommand.info)
        return
      }
      amount = parseInt(trimmed, 10)
    }

    if (amount < 0 || amount > sender.coins) {
      await reply(ctx, t.pix.declined)
      return
    }
    if (amount < MIN_PIX_COINS) {
      await reply(ctx, fill(t.pix.tooSmall, { min: num(MIN_PIX_COINS) }))
      return
    }

    if (!(await confirmByAuthor(ctx, CONFIRM_EVENT, { content: fill(t.pix.ask, { coins: num(amount), name: escapeMarkdown(recipient.displayName) }) }))) {
      await reply(ctx, t.pix.cancelled)
      return
    }

    const ok = await UsersDB.transferCoins(sender.id, recipient.id, amount)
    if (!ok) {
      await reply(ctx, t.pix.declined)
      return
    }

    await AuditDB.log(sender.id, 'coins.pix', { recipientUserId: recipient.id, amount })

    await NotificationsDB.add(recipient.id, { kind: 'pix', by: sender.id, coins: amount })
    const theirs = await repliesFor(platform, args.target)
    const dm = buildCtx(platform, args.target, recipient.displayName, args.target)
    await reply(dm, fill(theirs.t.pix.received, { name: mention(platform, ctx.message.author.id, sender.displayName), coins: theirs.num(amount) }))

    await reply(ctx, fill(t.pix.done, { coins: num(amount), name: escapeMarkdown(recipient.displayName) }))
  }
}
