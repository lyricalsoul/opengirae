import { Command, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { findCommand, listCommands } from '../../loaders/commands'
import { STAFF_GROUP_CHAT_ID } from '../../services/guards'
import * as texts from '@girae/i18n/pt/commands/index'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { categoryText, commandText, helpIn } from '../../services/commandText'

const PAGE_SIZE = 10
const BUTTONS_PER_ROW = 3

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
export const CATEGORIES = ORDER.map(([id, emoji]) => ({ id, emoji, commands: Object.keys(texts[id].commands) }))

const categoriesIn = ({ locale }: Replies, staff: boolean) => [
  ...CATEGORIES.map(c => ({ ...c, id: c.id as string, ...categoryText(c.id, locale) })),
  ...(staff ? [{
    id: 'staff', emoji: '🔧', title: 'Staff', description: 'administração da bot', // staff
    commands: listCommands().filter(c => c.guards.length > 0).map(c => c.module.info.name).sort(),
  }] : []),
]

async function isStaff(platform: Platform, authorId: string, chatId: string): Promise<boolean> {
  if (chatId === STAFF_GROUP_CHAT_ID) return true
  return !!(await UsersDB.getUserByPlatformAccount(platform, authorId))?.isAdmin
}

// these still work in the bot, but stay off the public page
const UNLISTED_ALIASES = new Set(['carimbar', 'gozar', 'sentar'])

// the part of the website's /commands page that has no language; bun run commands:export writes it there
export const publicCommands = () => CATEGORIES.map(({ id, commands }) => ({ id, commands: commands.map(name => {
  const { module } = findCommand(name)!
  return { name, aliases: (module.info.aliases ?? []).filter(a => !UNLISTED_ALIASES.has(a)), subs: helpIn(module).subs.map(s => s.name) }
}) }))

function helpText(name: string, { locale }: Replies): string {
  const { usage, description, subs } = helpIn(findCommand(name)!.module, locale)
  return `\`${usage}\`\n${escapeMarkdown(description)}${subs.map(s => `\n↳ \`${s.usage}\` — ${escapeMarkdown(s.description)}`).join('')}`
}

export async function renderPage(categoryId: string, page: number, authorId: string, platform: Platform, chatId: string, say: Replies) {
  const categories = categoriesIn(say, await isStaff(platform, authorId, chatId))
  const open = categories.find(c => c.id === categoryId)
  if (categoryId && !open) return null

  const buttons = categories.map(c => c === open
    ? { text: `✅ ${c.title}`, arg: '', page: 0 }
    : { text: `${c.emoji} ${c.title}`, arg: c.id, page: 0 })
  const extraRows: (typeof buttons)[] = []
  for (let i = 0; i < buttons.length; i += BUTTONS_PER_ROW) extraRows.push(buttons.slice(i, i + BUTTONS_PER_ROW))

  if (!open) {
    const list = categories.map(c => `${c.emoji} **${c.title}**: ${c.description}`).join('\n')
    return { content: fill(say.t.help.home, { list }), hasNext: false, totalPages: 1, extraRows }
  }

  const totalPages = Math.ceil(open.commands.length / PAGE_SIZE)
  const shown = open.commands.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(name => helpText(name, say)).join('\n\n')
  return {
    content: `${open.emoji} **${open.title}**\n_${open.description}_\n\n${shown}${say.pageOf(page, totalPages, '\n\n')}`,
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
    const { author, platform, chat } = ctx.message
    await replyPage(ctx, 'commands', '', (await renderPage('', 0, author.id, platform, chat.id, repliesIn(ctx.locale)))!)
  }

  @Page({ name: 'commands', restricted: true })
  static async commandsPage(arg: string, page: number, authorId: string, platform: Platform, chatId: string) {
    return renderPage(arg, page, authorId, platform, chatId, await repliesFor(platform, authorId))
  }
}
