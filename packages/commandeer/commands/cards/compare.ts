import { Command, CommandArgument, CommandArgumentType, Page } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import { DiscotecaDB } from '@girae/database/discoteca'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { cativeiroEmoji } from '../../constants'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { cardLabel, entryLine } from '../../services/labels'
import { commandText } from '../../services/commandText'

type Compared = { cards: Awaited<ReturnType<typeof CardsDB.compareWishlists>>['iHaveTheyWant']; entries: Awaited<ReturnType<typeof DiscotecaDB.compareWishlists>>['iHaveTheyWant'] }

const cardLine = (c: Compared['cards'][number]) => `${cardLabel(c)} \`${c.ownedCount}x\` ${cativeiroEmoji(c.ownedCount)}`

const linesOf = ({ cards, entries }: Compared) => [...cards.map(cardLine), ...entries.map(e => entryLine(e, e.ownedCount))]

const PAGE_SIZE = 10

// both sides advance together; a side that already ran out is left off the later pages
function section(rows: string[], page: number, title: string, empty: string): string | undefined {
  if (rows.length === 0) return page === 0 ? empty : undefined
  const slice = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  return slice.length > 0 ? `${title}\n\n${slice.join('\n')}` : undefined
}

export async function renderPage(targetIdArg: string, page: number, viewerPlatformId: string, platform: Platform, { t, pageOf }: Replies) {
  const texts = t.wish.compare
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerPlatformId)
  const target = await UsersDB.getUserById(parseInt(targetIdArg, 10))
  if (!viewer || !target) return null

  const targetPlatformId = await UsersDB.getPlatformIdForUser(target.id, platform)
  const name = targetPlatformId ? mention(platform, targetPlatformId, target.displayName) : escapeMarkdown(target.displayName)

  const viewable = UsersDB.isViewable(viewer.id, target)
  const [cards, entries] = await Promise.all([CardsDB.compareWishlists(viewer.id, target.id), DiscotecaDB.compareWishlists(viewer.id, target.id)])
  const iHave = linesOf({ cards: cards.iHaveTheyWant, entries: entries.iHaveTheyWant })
  const theyHave = viewable ? linesOf({ cards: cards.theyHaveIWant, entries: entries.theyHaveIWant }) : []
  const totalPages = Math.max(1, Math.ceil(Math.max(iHave.length, theyHave.length) / PAGE_SIZE))

  const content = [
    texts.title,
    section(iHave, page, fill(texts.iHave, { count: iHave.length, name }), fill(texts.iHaveNone, { name })),
    section(theyHave, page, fill(texts.theyHave, { count: theyHave.length, name }), fill(viewable ? texts.theyHaveNone : texts.private, { name })),
    pageOf(page, totalPages),
  ].filter(Boolean).join('\n\n')

  return { content, hasNext: page < totalPages - 1, totalPages }
}

export default class CompareCommand extends Command {
  static override info = {
    name: 'compare',
    ...commandText('compare'),
    aliases: ['comparar'],
  }

  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    const say = repliesIn(ctx.locale)
    if (args.target === ctx.message.author.id) {
      await reply(ctx, say.t.wish.compare.self)
      return
    }

    const target = await UsersDB.getUserByPlatformAccount(ctx.message.platform, args.target)
    if (!target) {
      await reply(ctx, say.t.common.targetNeverUsed)
      return
    }

    const page = await renderPage(String(target.id), 0, ctx.message.author.id, ctx.message.platform, say)
    if (page) await replyPage(ctx, 'compare', String(target.id), page)
  }

  @Page({ name: 'compare', restricted: true })
  static async comparePage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
