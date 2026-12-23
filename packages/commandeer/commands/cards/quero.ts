import { Command, Page } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { resolveSubcategoryByIdOrName, toId } from '../../services/commandArguments'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI } from '../../constants'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { replyUsage, commandText } from '../../services/commandText'

const MAX_IDS = 50
const PAGE_SIZE = 10
// caption cap is 1024 chars - same overflow guard as cts.ts
const MAX_CONTENT_LENGTH_FOR_PHOTO = 950

export async function renderPage(page: number, viewerTelegramId: string, platform: Platform, { t, pageOf }: Replies) {
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerTelegramId)
  if (!viewer) return null

  const { rows, total } = await CardsDB.getGoals(viewer.id, { limit: PAGE_SIZE, offset: page * PAGE_SIZE })
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const rowsText = rows.length > 0
    ? rows.map(r => `${r.categoryEmoji} \`${r.subcategoryId}\`. **${escapeMarkdown(r.subcategoryName)}**`).join('\n')
    : t.quero.empty

  const content = `${EMOJI.goal} ${t.quero.title}\n\n${rowsText}\n\n${pageOf(page, totalPages, '', '\n')}${EMOJI.browse} ${t.quero.howTo}`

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

      await replyPage(ctx, 'quero', '', page)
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

    const uniqueIds = [...new Set(tokens.map(toId))]
    const subcategoriesFound = await CardsDB.getSubcategoriesByIds(uniqueIds)
    const foundById = new Map(subcategoriesFound.map(s => [s.id, s]))

    const notFound = uniqueIds.filter(id => !foundById.has(id))
    if (notFound.length > 0) {
      await reply(ctx, fill(t.quero.notFound, { ids: notFound.map(id => `\`${id}\``).join(', ') }))
      return
    }

    const goals = new Set((await CardsDB.getGoalSubcategoryIdsForUser(user.id)).map(g => g.subcategoryId))
    const removedIds = uniqueIds.filter(id => goals.has(id))
    const addedIds = uniqueIds.filter(id => !goals.has(id))
    await Promise.all([CardsDB.removeFromGoals(user.id, removedIds), CardsDB.addToGoals(user.id, addedIds)])

    const namesOf = (ids: number[]) => ids.map(id => `\`${id}\`. **${escapeMarkdown(foundById.get(id)!.name)}**`).join('\n')
    const parts: string[] = []
    if (addedIds.length > 0) parts.push(`${EMOJI.goal} ${t.quero.addedList}\n${namesOf(addedIds)}`)
    if (removedIds.length > 0) parts.push(`💔 ${t.quero.removedList}\n${namesOf(removedIds)}`)
    await reply(ctx, parts.join('\n\n'))
  }

  @Page({ name: 'quero', restricted: true })
  static async queroListPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(page, authorId, platform, await repliesFor(platform, authorId))
  }
}
