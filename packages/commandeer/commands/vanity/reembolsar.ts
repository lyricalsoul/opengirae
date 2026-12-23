import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { REFUND_WINDOW_MS } from '@girae/database/constants'
import { VanitiesDB } from '@girae/database/vanities'
import { UsersDB } from '@girae/database/users'
import { AuditDB } from '@girae/database/audit'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { confirmByAuthor } from '../../services/prompts'
import type { VanityType } from '../../services/vanity/vanityBrowser'
import { commandText } from '../../services/commandText'

function minutesLeft(boughtAt: Date): number {
  const deadline = boughtAt.getTime() + REFUND_WINDOW_MS
  return Math.max(0, Math.ceil((deadline - Date.now()) / 60_000))
}

export default class ReembolsarCommand extends Command {
  static override info = {
    name: 'reembolsar',
    ...commandText('reembolsar'),
    aliases: ['refund', 'estornar'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'itemId', type: CommandArgumentType.NUMBER, nullable: true, description: 'ID do item comprado' }])
  static override async execute(ctx: IncomingCommand, args: { itemId?: number }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const { t, num } = repliesIn(ctx.locale)
    const texts = t.store.refund
    const typeOf = (i: { type: string }) => t.store[i.type as VanityType].one
    const refundable = await VanitiesDB.getRefundableItems(user.id)

    if (args.itemId === undefined) {
      const list = refundable.map(i =>
        `🛍 \`${i.id}\`. **${escapeMarkdown(i.title)}** (${typeOf(i)}) — ${fill(texts.line, { price: num(i.pricePaid ?? 0), minutes: minutesLeft(i.boughtAt) })}`)
      await reply(ctx, list.length === 0 ? texts.none : fill(texts.list, { list: list.join('\n') }))
      return
    }

    const target = refundable.find(i => i.id === args.itemId)
    if (!target) {
      await reply(ctx, texts.notFound)
      return
    }
    const title = escapeMarkdown(target.title)
    if (!(await confirmByAuthor(ctx, 'reembolsar:confirm', { content: fill(texts.ask, { title, type: typeOf(target), price: num(target.pricePaid ?? 0) }) }))) return

    const result = await VanitiesDB.refundItem(user.id, target.id)
    if (!result.ok) {
      await reply(ctx, texts.late)
      return
    }

    await AuditDB.log(user.id, 'vanity.refund', { itemId: target.id, title: result.title, refundedPrice: result.refundedPrice })
    await reply(ctx, fill(texts.done, { title, price: num(result.refundedPrice) }))
  }
}
