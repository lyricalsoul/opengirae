import { Command, CommandArgument, CommandArgumentType, Page } from '@girae/common/commands'
import { reply, pageNavRow } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { CardsDB } from '@girae/database/cards'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { EMOJI, cativeiroEmoji } from '../../constants'

type CardRow = { id: number; name: string; rarityName: string; rarityEmoji: string; ownedCount: number }

const cardLine = (c: CardRow) => `${c.rarityEmoji} \`${c.id}\`. **${escapeMarkdown(c.name)}** \`${c.ownedCount}x\` ${cativeiroEmoji(c.ownedCount)}`

const PAGE_SIZE = 10

// both sides advance together; a side that already ran out is left off the later pages
function section(rows: CardRow[], page: number, title: string, empty: string): string | undefined {
  if (rows.length === 0) return page === 0 ? empty : undefined
  const slice = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  return slice.length > 0 ? `${title}\n\n${slice.map(cardLine).join('\n')}` : undefined
}

export async function renderPage(targetIdArg: string, page: number, viewerPlatformId: string, platform: Platform) {
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerPlatformId)
  const target = await UsersDB.getUserById(parseInt(targetIdArg, 10))
  if (!viewer || !target) return null

  const targetPlatformId = await UsersDB.getPlatformIdForUser(target.id, platform)
  const name = targetPlatformId ? mention(platform, targetPlatformId, target.displayName) : escapeMarkdown(target.displayName)

  const viewable = UsersDB.isViewable(viewer.id, target)
  const compared = await CardsDB.compareWishlists(viewer.id, target.id)
  const iHave = compared.iHaveTheyWant
  const theyHave = viewable ? compared.theyHaveIWant : []
  const totalPages = Math.max(1, Math.ceil(Math.max(iHave.length, theyHave.length) / PAGE_SIZE))

  const content = [
    '🔍 Comparando listas de desejos',
    section(iHave, page, `🎁 Você tem \`${iHave.length}\` que ${name} quer:`, `🎁 Você não tem nenhum card trocável que ${name} quer.`),
    section(theyHave, page, `🎁 ${name} tem \`${theyHave.length}\` que você quer:`, viewable
      ? `🎁 ${name} não tem nenhum card trocável que você quer.`
      : `🔒 ${name} ativou o modo privado — não é possível ver o que ele(a) tem que você quer.`),
    totalPages > 1 ? `${EMOJI.page} Página \`${page + 1}\` de **${totalPages}**` : undefined,
  ].filter(Boolean).join('\n\n')

  return { content, hasNext: page < totalPages - 1, totalPages }
}

export default class CompareCommand extends Command {
  static override info = {
    name: 'compare',
    description: 'Mostra o que você tem que a outra pessoa quer, e o contrário',
    usage: '/compare @usuário (ou em resposta ao usuário)',
    aliases: ['comparar'],
  }

  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION, description: 'Usuário para comparar' }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    const targetTelegramId = args.target

    if (targetTelegramId === ctx.message.author.id) {
      await reply(ctx, 'Você não pode comparar sua lista de desejos com você mesmo! 😅')
      return
    }

    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!viewer) return

    const target = await UsersDB.getUserByPlatformAccount(ctx.message.platform, targetTelegramId)
    if (!target) {
      await reply(ctx, 'O usuário mencionado nunca usou a bot! Talvez você marcou a pessoa errada?')
      return
    }

    const page = await renderPage(String(target.id), 0, ctx.message.author.id, ctx.message.platform)
    if (!page) return

    const navRow = pageNavRow('compare', String(target.id), 0, page.hasNext, page.totalPages)
    await reply(ctx, { content: page.content, buttonRows: navRow.length ? [navRow] : undefined })
  }

  @Page({ name: 'compare', restricted: true })
  static async comparePage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg, page, authorId, platform)
  }
}
