import { Command, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI, cativeiroEmoji } from '../../constants'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { categoryButtonRows } from '../../services/categoryButtons'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 10

async function renderPage(viewer: { id: number; displayName: string }, page: number, { t, pick, pageOf }: Replies, categoryId?: number) {
  const [{ rows, total }, categories] = await Promise.all([
    CardsDB.getDuplicateCards(viewer.id, { categoryId, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    CardsDB.getDuplicateCategories(viewer.id),
  ])
  const open = categories.find(c => c.categoryId === categoryId)
  const all = categories.reduce((sum, c) => sum + c.count, 0)
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const cardLines = rows.length > 0
    ? rows.map(c => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}** \`${c.ownedCount}x\` ${cativeiroEmoji(c.ownedCount)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_`).join('\n')
    : t.cards.duplicates.none

  const content = `${EMOJI.owner} \`${viewer.id}\`. ${fill(t.cards.duplicates.of, { name: escapeMarkdown(viewer.displayName) })}
${EMOJI.dice} ${fill(pick(t.cards.duplicates.count, all), { count: all })}
${open ? `${fill(t.cards.onlyFrom, { category: escapeMarkdown(open.categoryName ?? '?'), count: total })}\n` : ''}
${cardLines}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${t.cards.duplicates.howTo}`

  const extraRows = categoryId || categories.filter(c => c.categoryId).length > 1 ? categoryButtonRows(categories, categoryId, id => id ? `c${id}` : '') : []
  return { content, hasNext: page < totalPages - 1, totalPages, extraRows }
}

export default class DuplicadosCommand extends Command {
  static override info = {
    name: 'duplicados',
    ...commandText('duplicados'),
    aliases: ['dup', 'dupes', 'duplicatas'],
  }

  static override async execute(ctx: IncomingCommand) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    await replyPage(ctx, 'duplicados', '', await renderPage(viewer, 0, repliesIn(ctx.locale)))
  }

  @Page({ name: 'duplicados', restricted: true })
  static async duplicadosPage(arg: string, page: number, authorId: string, platform: Platform) {
    // a bare number is the player's id, in messages from before the category buttons
    const categoryId = arg.startsWith('c') ? Number(arg.slice(1)) || undefined : undefined
    const viewer = await UsersDB.getUserByPlatformAccount(platform, authorId)
    return viewer ? renderPage(viewer, page, await repliesFor(platform, authorId), categoryId) : null
  }
}
