import { Command, Page } from '@girae/common/commands'
import { reply, pageNavRow, toPageButton } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { findCommand, listCommands } from '../../loaders/commands'
import { STAFF_GROUP_CHAT_ID } from '../../services/guards'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI } from '../../constants'

const PAGE_SIZE = 10
const BUTTONS_PER_ROW = 3

interface HelpCategory { id: string; emoji: string; title: string; description: string; commands: string[] }

// tests/help fails if a public command is missing from here
export const CATEGORIES: HelpCategory[] = [
  { id: 'girar', emoji: '🎲', title: 'Giros', description: 'gire cards, colete seu daily e cuide das moedas',
    commands: ['girar', 'girarauto', 'quero', 'daily', 'balance', 'pix', 'receita', 'clear'] },
  { id: 'cards', emoji: '🃏', title: 'Cards', description: 'veja seus cards, coleções e cativeiros',
    commands: ['card', 'cts', 'cards', 'duplicados', 'cat', 'clc', 'clcimg', 'cols', 'del', 'delclc', 'cativeiros', 'upload', 'emojicard'] },
  { id: 'trocas', emoji: '🔄', title: 'Trocas', description: 'troque, doe e escolha o que é trocável',
    commands: ['trade', 'strade', 'add', 'remove', 'doar', 'doarclc', 'troco', 'naotroco', 'trococat', 'naotrococat', 'autotroca'] },
  { id: 'desejos', emoji: '💝', title: 'Desejos', description: 'monte sua lista de desejos e compare com a dos outros',
    commands: ['wish', 'compare', 'wlcat', 'wishfaltanteclc', 'cwl'] },
  { id: 'loja', emoji: '🛍', title: 'Loja', description: 'compre itens de perfil e participe de leilões',
    commands: ['loja', 'inv', 'bg', 'sticker', 'comprar', 'reembolsar', 'leilao'] },
  { id: 'perfil', emoji: '👤', title: 'Perfil', description: 'personalize seu perfil e veja os rankings',
    commands: ['profile', 'bio', 'favcard', 'favcolor', 'favalbum', 'favsingle', 'rep', 'rank', 'privacy'] },
  { id: 'disco', emoji: '💽', title: 'Discoteca', description: 'colecione e troque álbuns e singles',
    commands: ['disco', 'albuns', 'singles', 'generos', 'wishdisco', 'tradedisco', 'stradedisco', 'adddisco', 'removedisco', 'doardisco', 'doarclcdisco', 'trocodisco', 'naotrocodisco', 'venderdisco'] },
  { id: 'bot', emoji: '🤖', title: 'Bot', description: 'conta, ajuda e status',
    commands: ['start', 'commands', 'link', 'ping'] },
]

const staffCategory = (): HelpCategory => ({
  id: 'staff', emoji: '🔧', title: 'Staff', description: 'administração da bot',
  commands: listCommands().filter(c => c.guards.length > 0).map(c => c.module.info.name).sort(),
})

async function isStaff(platform: Platform, authorId: string, chatId: string): Promise<boolean> {
  if (chatId === STAFF_GROUP_CHAT_ID) return true
  return !!(await UsersDB.getUserByPlatformAccount(platform, authorId))?.isAdmin
}

function describe(name: string) {
  const { info, subcommands } = findCommand(name)!.module as typeof Command & { subcommands?: Record<string, { description?: string }> }
  const usage = info.usage ?? `/${name}`
  // aliases share the entry of the subcommand they point to
  const subs = Object.entries(subcommands ?? {})
    .filter(([sub, entry], i, all) => !usage.includes(sub) && all.findIndex(([, e]) => e === entry) === i)
    .map(([sub, entry]) => ({ usage: `/${name} ${sub}`, description: entry.description ?? '' }))
  return { name, usage, description: info.description, aliases: info.aliases ?? [], subs }
}

// these still work in the bot, but stay off the public page: old jokes, and names two commands share
const UNLISTED_ALIASES = new Set(['carimbar', 'gozar', 'sentar', 'micar', 'imicae'])

// what the website's /commands page shows; bun run commands:export writes it there
export const publicHelp = () => CATEGORIES.map(({ id, title, description, commands }) => ({ id, title, description, commands: commands.map(name => {
  const help = describe(name)
  return { ...help, aliases: help.aliases.filter(a => !UNLISTED_ALIASES.has(a)) }
}) }))

function commandText(name: string): string {
  const { usage, description, subs } = describe(name)
  return `\`${usage}\`\n${escapeMarkdown(description)}${subs.map(s => `\n↳ \`${s.usage}\` — ${escapeMarkdown(s.description)}`).join('')}`
}

export async function renderPage(categoryId: string, page: number, authorId: string, platform: Platform, chatId: string) {
  const categories = await isStaff(platform, authorId, chatId) ? [...CATEGORIES, staffCategory()] : CATEGORIES
  const open = categories.find(c => c.id === categoryId)
  if (categoryId && !open) return null

  const buttons = categories.map(c => c === open
    ? { text: `✅ ${c.title}`, arg: '', page: 0 }
    : { text: `${c.emoji} ${c.title}`, arg: c.id, page: 0 })
  const extraRows: (typeof buttons)[] = []
  for (let i = 0; i < buttons.length; i += BUTTONS_PER_ROW) extraRows.push(buttons.slice(i, i + BUTTONS_PER_ROW))

  if (!open) {
    const list = categories.map(c => `${c.emoji} **${c.title}**: ${c.description}`).join('\n')
    return { content: `📜 **Comandos da Giraê**\n\n${list}\n\n${EMOJI.browse} Escolha uma categoria para ver os comandos.`, hasNext: false, totalPages: 1, extraRows }
  }

  const totalPages = Math.ceil(open.commands.length / PAGE_SIZE)
  const shown = open.commands.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(commandText).join('\n\n')
  const pageInfo = totalPages > 1 ? `\n\n${EMOJI.page} Página \`${page + 1}\` de **${totalPages}**` : ''
  return {
    content: `${open.emoji} **${open.title}**\n_${open.description}_\n\n${shown}${pageInfo}`,
    hasNext: page < totalPages - 1,
    totalPages,
    extraRows,
  }
}

export default class CommandsCommand extends Command {
  static override info = {
    name: 'commands',
    description: 'Mostra os comandos da bot, por categoria',
    usage: '/commands',
    aliases: ['comandos', 'help', 'ajuda']
  }

  static override async execute(ctx: IncomingCommand) {
    const page = (await renderPage('', 0, ctx.message.author.id, ctx.message.platform, ctx.message.chat.id))!
    const navRow = pageNavRow('commands', '', 0, page.hasNext, page.totalPages)
    await reply(ctx, {
      content: page.content,
      buttonRows: [...page.extraRows.map(row => row.map(b => toPageButton('commands', b))), ...(navRow.length ? [navRow] : [])],
    })
  }

  @Page({ name: 'commands', restricted: true })
  static async commandsPage(arg: string, page: number, authorId: string, platform: Platform, chatId: string) {
    return renderPage(arg, page, authorId, platform, chatId)
  }
}
