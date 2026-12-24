import { Command, Page, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { renderEntryLine, renderCollectionMarker } from './disco'
import { buildFilterArg, parseFilterArg, filterAdviceText, filterButtonsRow } from '@girae/common/utilities/pageFilters'
import { entryFilterConditions, ENTRY_FILTERS } from '../../services/discoteca/entryFilters'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 20
type Subcategory = NonNullable<Awaited<ReturnType<typeof DiscotecaDB.getSubcategory>>>

async function renderGenresPage(page: number, { t, pageOf }: Replies) {
  const subcategories = await DiscotecaDB.getSubcategories()
  const totalPages = Math.max(1, Math.ceil(subcategories.length / PAGE_SIZE))
  const slice = subcategories.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const list = slice.map(s => `${s.emoji} \`${s.id}\`. **${escapeMarkdown(s.name)}**`).join('\n')

  return {
    content: `${fill(t.disco.genres, { list })}${pageOf(page, totalPages, '\n\n')}\n\n${t.disco.genresHowTo}`,
    hasNext: (page + 1) * PAGE_SIZE < subcategories.length,
    totalPages,
  }
}

async function renderGenreEntriesPage(subcategoryId: number, userId: number, page: number, rawArg: string, platform: Platform, say: Replies) {
  const { t, pageOf } = say
  const subcategory = await DiscotecaDB.getSubcategory(subcategoryId)
  if (!subcategory) return null

  const { active, rest } = parseFilterArg(rawArg)
  const filters = entryFilterConditions(active)
  const offset = page * PAGE_SIZE
  const { rows, total, owned, filteredTotal } = await DiscotecaDB.getEntriesForGenre(subcategoryId, userId, PAGE_SIZE, offset, filters)
  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE))

  const type = subcategory.isAlbum ? 'album' : 'single'
  const lines = rows.map(renderEntryLine(platform)).join('\n') || t.disco.none
  const advice = filterAdviceText(ENTRY_FILTERS, active, filteredTotal, t.disco[type].many, say)

  return {
    content: `${subcategory.emoji} \`${subcategory.id}\`. **${escapeMarkdown(subcategory.name)}**\n${renderCollectionMarker(total, owned, type, say)}\n${advice}\n${lines}${pageOf(page, totalPages, '\n\n')}`,
    photoUrl: subcategory.imageUrl ?? undefined,
    hasNext: offset + rows.length < filteredTotal,
    totalPages,
    extraRows: [filterButtonsRow(ENTRY_FILTERS, active, rest)],
  }
}

export default class GenerosCommand extends Command {
  static override info = {
    name: 'generos',
    ...commandText('generos'),
    aliases: ['genero', 'genres', 'genre'],
  }

  @CommandArgument([{ name: 'genre', type: CommandArgumentType.DISCOTECA_SUBCATEGORY, nullable: true }])
  static override async execute(ctx: IncomingCommand, args: { genre?: Subcategory }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)

    const say = repliesIn(ctx.locale)

    if (args.genre) {
      const arg = buildFilterArg([], String(args.genre.id))
      const page = await renderGenreEntriesPage(args.genre.id, user?.id ?? 0, 0, arg, ctx.message.platform, say)
      if (page) await replyPage(ctx, 'generosEntries', arg, page)
      return
    }
    await replyPage(ctx, 'generos', '', await renderGenresPage(0, say))
  }

  @Page({ name: 'generos', restricted: true })
  static async generosPage(_arg: string, page: number, authorId: string, platform: Platform) {
    return renderGenresPage(page, await repliesFor(platform, authorId))
  }

  @Page({ name: 'generosEntries', restricted: true })
  static async generosEntriesPage(arg: string, page: number, authorId: string, platform: Platform) {
    const { rest } = parseFilterArg(arg)
    const user = await UsersDB.getUserByPlatformAccount(platform, authorId)
    return renderGenreEntriesPage(parseInt(rest, 10), user?.id ?? 0, page, arg, platform, await repliesFor(platform, authorId))
  }
}
