import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply, pageNavRow } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { SettingsDB } from '@girae/database/settings'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 20

async function renderPage(categoryId: number, page: number, { t }: Replies) {
  const category = await CardsDB.getCategory(categoryId)
  if (!category) return null

  const subs = await CardsDB.getSubcategoriesWithCardCounts(categoryId)
  const totalPages = Math.max(1, Math.ceil(subs.length / PAGE_SIZE))
  const slice = subs.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const rows = slice.length > 0
    ? slice.map(s => `${EMOJI.subcategory} \`${s.id}\`. **${escapeMarkdown(s.name)}** (\`${s.cardCount}\` cards)`).join('\n')
    : t.cards.category.none
  const pageInfo = totalPages > 1 ? `${EMOJI.page} ${fill(t.common.page, { page: page + 1, total: totalPages })}\n` : ''

  const content = `${category.emoji} \`${category.id}\`. **${escapeMarkdown(category.name)}**
${EMOJI.dice} ${fill(t.cards.category.total, { count: subs.length })}

${rows}

${pageInfo}${EMOJI.browse} ${t.cards.category.howTo}`

  return { content, photoUrl: category.drawImageUrl ?? undefined, hasNext: page < totalPages - 1, totalPages }
}

async function replyAllCategories(ctx: IncomingCommand) {
  const categories = await CardsDB.getCategories()
  const discotecaEnabled = await SettingsDB.isDiscotecaEnabled()
  const lines = categories.map(c => `${c.emoji} \`${c.id}\`. **${escapeMarkdown(c.name)}**`)
  if (discotecaEnabled) lines.push('💽 **Discoteca**')
  await reply(ctx, `${repliesIn(ctx.locale).t.cards.category.pick}\n\n${lines.join('\n')}`)
}

export default class CategoryCommand extends Command {
  static override info = {
    name: 'cat',
    ...commandText('cat'),
    aliases: ['cats', 'ctg'],
  }

  @CommandArgument([{ name: 'category', type: CommandArgumentType.CATEGORY, nullable: true, description: 'ID ou nome da categoria' }])
  static override async execute(ctx: IncomingCommand, args: { category?: NonNullable<Awaited<ReturnType<typeof CardsDB.getCategory>>> }) {
    if (!args.category) {
      await replyAllCategories(ctx)
      return
    }

    const page = await renderPage(args.category.id, 0, repliesIn(ctx.locale))
    if (!page) return

    const navRow = pageNavRow('cat', String(args.category.id), 0, page.hasNext, page.totalPages)
    await reply(ctx, {
      content: page.content,
      photoUrl: page.photoUrl,
      buttonRows: navRow.length ? [navRow] : undefined,
    })
  }

  @Page({ name: 'cat', restricted: true })
  static async catPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(parseInt(arg, 10), page, await repliesFor(platform, authorId))
  }
}
