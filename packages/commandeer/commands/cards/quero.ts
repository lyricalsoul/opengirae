import { Command, Page } from '@girae/common/commands'
import { reply, pageNavRow } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { resolveSubcategoryByIdOrName } from '../../services/commandArguments'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI } from '../../constants'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { replyUsage, commandText } from '../../services/commandText'

const MAX_IDS = 50
const PAGE_SIZE = 10
// caption cap is 1024 chars - same overflow guard as cts.ts
const MAX_CONTENT_LENGTH_FOR_PHOTO = 950

export async function renderPage(page: number, viewerTelegramId: string, platform: Platform, { t }: Replies) {
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerTelegramId)
  if (!viewer) return null

  const { rows, total } = await CardsDB.getGoals(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const rowsText = rows.length > 0
    ? rows.map(r => `${r.categoryEmoji} \`${r.subcategoryId}\`. **${escapeMarkdown(r.subcategoryName)}**`).join('\n')
    : t.quero.empty
  const pageInfo = totalPages > 1 ? `${EMOJI.page} ${fill(t.common.page, { page: page + 1, total: totalPages })}\n` : ''

  const content = `${EMOJI.goal} ${t.quero.title}\n\n${rowsText}\n\n${pageInfo}${EMOJI.browse} ${t.quero.howTo}`

  let photoUrl: string | undefined
  if (content.length <= MAX_CONTENT_LENGTH_FOR_PHOTO) {
    // first-ever favorite's banner, stable across page clicks
    photoUrl = page === 0
      ? (rows[0]?.imageUrl ?? undefined)
      : ((await CardsDB.getGoals(viewer.id, { limit: 1, offset: 0 })).rows[0]?.imageUrl ?? undefined)
  }

  return { content, photoUrl, hasNext: page < totalPages - 1, totalPages }
}

export default class QueroCommand extends Command {
  static override info = {
    name: 'quero',
    ...commandText('quero'),
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    const { t } = say
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const rawArgs = ctx.args.join(' ').trim()
    if (!rawArgs) {
      const page = await renderPage(0, ctx.message.author.id, ctx.message.platform, say)
      if (!page) return

      const navRow = pageNavRow('quero', '', 0, page.hasNext, page.totalPages)
      await reply(ctx, {
        content: page.content,
        photoUrl: page.photoUrl,
        buttonRows: navRow.length ? [navRow] : undefined,
      })
      return
    }

    const tokens = rawArgs.split(/\s+/).filter(Boolean)

    if (tokens.length === 1 || !tokens.every(t => /^\d+$/.test(t))) {
      const outcome = await resolveSubcategoryByIdOrName(rawArgs, ctx.locale)
      if (!outcome.ok) {
        await (outcome.message ? reply(ctx, outcome.message) : replyUsage(ctx, QueroCommand.info))
        return
      }
      const subcategory = outcome.value as { id: number; name: string }

      const alreadyGoal = await CardsDB.isOnGoals(user.id, subcategory.id)
      if (alreadyGoal) {
        await CardsDB.removeFromGoals(user.id, subcategory.id)
        await reply(ctx, `💔 ${fill(t.quero.removed, { name: escapeMarkdown(subcategory.name) })}`)
      } else {
        await CardsDB.addToGoals(user.id, subcategory.id)
        await reply(ctx, `${EMOJI.goal} ${fill(t.quero.added, { name: escapeMarkdown(subcategory.name) })}`)
      }
      return
    }

    if (tokens.length > MAX_IDS) {
      await reply(ctx, fill(t.quero.tooMany, { max: MAX_IDS }))
      return
    }

    const uniqueIds = [...new Set(tokens.map(Number))]
    const subcategoriesFound = await CardsDB.getSubcategoriesByIds(uniqueIds)
    const foundById = new Map(subcategoriesFound.map(s => [s.id, s]))

    const notFound = uniqueIds.filter(id => !foundById.has(id))
    if (notFound.length > 0) {
      await reply(ctx, fill(t.quero.notFound, { ids: notFound.map(id => `\`${id}\``).join(', ') }))
      return
    }

    const added: string[] = []
    const removed: string[] = []

    for (const id of uniqueIds) {
      const subcategory = foundById.get(id)!
      const alreadyGoal = await CardsDB.isOnGoals(user.id, id)
      if (alreadyGoal) {
        await CardsDB.removeFromGoals(user.id, id)
        removed.push(`\`${subcategory.id}\`. **${escapeMarkdown(subcategory.name)}**`)
      } else {
        await CardsDB.addToGoals(user.id, id)
        added.push(`\`${subcategory.id}\`. **${escapeMarkdown(subcategory.name)}**`)
      }
    }

    const parts: string[] = []
    if (added.length > 0) parts.push(`${EMOJI.goal} ${t.quero.addedList}\n${added.join('\n')}`)
    if (removed.length > 0) parts.push(`💔 ${t.quero.removedList}\n${removed.join('\n')}`)
    await reply(ctx, parts.join('\n\n'))
  }

  @Page({ name: 'quero', restricted: true })
  static async queroListPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(page, authorId, platform, await repliesFor(platform, authorId))
  }
}
