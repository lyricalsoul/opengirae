import { Command, Page } from '@girae/common/commands'
import { reply, pageNavRow, toPageButton } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { findCommand, listCommands } from '../../loaders/commands'
import { STAFF_GROUP_CHAT_ID } from '../../services/guards'
import * as texts from '@girae/i18n/pt/commands/index'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { EMOJI } from '../../constants'
import { commandText } from '../../services/commandText'

const PAGE_SIZE = 10
const BUTTONS_PER_ROW = 3

interface HelpCategory { id: string; emoji: string; title: string; description: string; commands: string[] }

const ORDER = [
  ['girar', '🎲'],
  ['cards', '🃏'],
  ['trocas', '🔄'],
  ['desejos', '💝'],
  ['loja', '🛍'],
  ['perfil', '👤'],
  ['disco', '💽'],
  ['bot', '🤖'],
] as const

// what each one holds is in packages/i18n/texts/commands. tests/help fails if a public command is missing there
export const CATEGORIES: HelpCategory[] = ORDER.map(([id, emoji]) => {
  const { title, description, commands } = texts[id]
  return { id, emoji, title, description, commands: Object.keys(commands) }
})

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
    .map(([sub, entry]) => ({ name: sub, usage: `/${name} ${sub}`, description: entry.description ?? '' }))
  return { name, usage, description: info.description, aliases: info.aliases ?? [], subs }
}

// these still work in the bot, but stay off the public page: old jokes, and names two commands share
const UNLISTED_ALIASES = new Set(['carimbar', 'gozar', 'sentar', 'micar', 'imicae'])

// the part of the website's /commands page that has no language; bun run commands:export writes it there
export const publicCommands = () => CATEGORIES.map(({ id, commands }) => ({ id, commands: commands.map(name => {
  const { aliases, subs } = describe(name)
  return { name, aliases: aliases.filter(a => !UNLISTED_ALIASES.has(a)), subs: subs.map(s => s.name) }
}) }))

function helpText(name: string): string {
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
  const shown = open.commands.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(helpText).join('\n\n')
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
    ...commandText('commands'),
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
