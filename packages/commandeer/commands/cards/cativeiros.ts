import { Command, Page } from '@girae/common/commands'
import { reply, pageNavRow } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { generateWishlistImage } from '@girae/common/ditto'
import { cativeiroEmoji } from '../../constants'
import { resolveDisplayEmoji } from '@girae/common/utilities/customEmoji'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 10

export async function renderPage(viewerUserIdArg: string, page: number, platform: Platform, { t, pick }: Replies) {
  const viewerId = parseInt(viewerUserIdArg, 10)
  const viewer = await UsersDB.getUserById(viewerId)
  if (!viewer) return null

  const { rows, total } = await CardsDB.getCativeiroEligibleCards(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  if (total === 0) {
    return {
      content: t.cativeiro.none,
      photoUrl: undefined,
      hasNext: false,
      totalPages: 1,
    }
  }

  const cardLines = rows.map(c => {
    const rarityOrCustom = resolveDisplayEmoji(c.customEmoji, c.rarityEmoji, platform === 'telegram')
    const subLabel = c.subcategoryName ? ` ${cativeiroEmoji(c.ownedCount)} — _${escapeMarkdown(c.subcategoryName)}_` : ''
    return `${rarityOrCustom} \`${c.id}\`. **${escapeMarkdown(c.name)}** \`${c.ownedCount}x\`${subLabel}`
  }).join('\n')
  const pageInfo = totalPages > 1 ? `\n\n📃 ${fill(t.common.page, { page: page + 1, total: totalPages })}` : ''

  const content = `👤 \`${viewer.id}\`. ${fill(t.cativeiro.of, { name: escapeMarkdown(viewer.displayName) })}
👑 ${fill(pick(t.cativeiro.active, total), { count: total })}

${cardLines}

${t.cativeiro.useUpload}${pageInfo}`

  const dittoCards = rows
    .map(c => ({ id: c.id, name: c.name, imageUrl: c.customMediaUrl ?? c.imageUrl }))
    .filter((c): c is { id: number; name: string; imageUrl: string } => !!c.imageUrl)
  const image = dittoCards.length > 0 ? await generateWishlistImage(dittoCards) : null

  return { content, photoUrl: image?.url, hasNext: page < totalPages - 1, totalPages }
}

export default class CativeirosCommand extends Command {
  static override info = {
    name: 'cativeiros',
    ...commandText('cativeiros'),
  }

  static override async execute(ctx: IncomingCommand) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const platform = ctx.message.platform
    const page = await renderPage(String(viewer.id), 0, platform, repliesIn(ctx.locale))
    if (!page) return

    const navRow = pageNavRow('cativeiros', String(viewer.id), 0, page.hasNext, page.totalPages)
    await reply(ctx, { content: page.content, photoUrl: page.photoUrl, buttonRows: navRow.length ? [navRow] : undefined })
  }

  @Page({ name: 'cativeiros', restricted: true })
  static async cativeirosPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, platform, await repliesFor(platform, authorId))
  }
}
