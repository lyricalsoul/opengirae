import { Command, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { EMOJI, cativeiroEmoji } from '../../constants'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 10

async function renderPage(viewerUserIdArg: string, page: number, { t, pick, pageOf }: Replies) {
  const viewerId = parseInt(viewerUserIdArg, 10)
  const viewer = await UsersDB.getUserById(viewerId)
  if (!viewer) return null

  const { rows, total } = await CardsDB.getDuplicateCards(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const cardLines = rows.length > 0
    ? rows.map(c => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}** \`${c.ownedCount}x\` ${cativeiroEmoji(c.ownedCount)} — _${escapeMarkdown(c.subcategoryName ?? '?')}_`).join('\n')
    : t.cards.duplicates.none

  const content = `${EMOJI.owner} \`${viewer.id}\`. ${fill(t.cards.duplicates.of, { name: escapeMarkdown(viewer.displayName) })}
${EMOJI.dice} ${fill(pick(t.cards.duplicates.count, total), { count: total })}

${cardLines}

${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${t.cards.duplicates.howTo}`

  return { content, hasNext: page < totalPages - 1, totalPages }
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

    const page = await renderPage(String(viewer.id), 0, repliesIn(ctx.locale))
    if (!page) return

    await replyPage(ctx, 'duplicados', String(viewer.id), page)
  }

  @Page({ name: 'duplicados', restricted: true })
  static async duplicadosPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, await repliesFor(platform, authorId))
  }
}
