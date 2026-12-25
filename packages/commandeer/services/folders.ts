import { reply, replyPage } from '@girae/common/dbos/messaging'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { escapeMarkdown, playerMarkdown } from '@girae/common/utilities/markdown'
import { normalizeText } from '@girae/common/utilities/normalizeText'
import { MAX_FOLDERS } from '@girae/database/folderRules'
import { FoldersDB, type Folder } from '@girae/database/folders'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { EMOJI } from '../constants'
import { toId } from './commandArguments'
import { cardItems, discotecaItems } from './items'
import { pictureOf } from './wishlist'

const PAGE_SIZE = 10
// telegram's limit for the text under a picture
const MAX_CAPTION = 1024

export const itemsOf = (folder: { kind: Folder['kind'] }) => folder.kind === 'cards' ? cardItems : discotecaItems
export const folderName = (folder: { name: string }) => escapeMarkdown(folder.name)

type Named = { id: number; name: string }

// `several` is the text that fits more than one
type Split<T> = { folder?: T; id?: number; rest: string; several?: string }

const plain = (text: string) => normalizeText(text.trim().replace(/\s+/g, ' '))

// a number at the end has to be all of the one in the name, or a card's id would pass for the start of it
function fitting<T extends Named>(text: string, list: T[]) {
  const part = ` ${plain(text)}${/\d\s*$/.test(text) ? ' ' : ''}`
  return list.filter(f => ` ${normalizeText(f.name)} `.includes(part))
}

// a pasta's name can have spaces, so the longest one that starts the text wins and the rest is for the command.
// then comes an id, then part of a name, from the start of any of its words. `whole` is for a command with nothing after the name
export function splitFolder<T extends Named>(raw: string, list: T[], whole = false): Split<T> {
  const typed = raw.trim()
  const total = typed ? typed.split(/\s+/).length : 0
  const starts = Array.from({ length: total }, (_, i) => typed.match(new RegExp(`^(?:\\S+\\s*){${total - i}}`))![0]).slice(0, whole ? 1 : total)
  for (const start of starts) {
    const folder = list.find(f => normalizeText(f.name) === plain(start))
    if (folder) return { folder, rest: typed.slice(start.length) }
  }
  const id = typed.match(whole ? /^(\d+)$/ : /^(\d+)(?:\s+|$)/)
  if (id) return { folder: list.find(f => f.id === toId(id[1]!)), id: toId(id[1]!), rest: typed.slice(id[0].length) }
  for (const start of starts) {
    const found = fitting(start, list)
    if (found.length === 1) return { folder: found[0], rest: typed.slice(start.length) }
    if (found.length) return { several: plain(start), rest: typed.slice(start.length) }
  }
  return { rest: typed }
}

type Listed = Named & { kind: Folder['kind']; count: number }

export const folderLines = (list: Listed[], { t, pick }: Pick<Replies, 't' | 'pick'>) =>
  list.map(f => `\`${f.id}\`. **${folderName(f)}** — ${fill(pick(t.folder[itemsOf(f).what].listed, f.count), { count: f.count })}`).join('\n')

const renderMatches = (text: string, list: Listed[], page: number, size: number, say: Replies) => {
  const found = fitting(text, list)
  const totalPages = Math.max(1, Math.ceil(found.length / size))
  return {
    content: `${fill(say.t.arguments.results, { count: found.length })}\n\n${folderLines(found.slice(page * size, (page + 1) * size), say)}${say.pageOf(page, totalPages, '\n\n')}\n\n${say.t.arguments.useId}`,
    hasNext: page < totalPages - 1,
    totalPages,
  }
}

// the text goes in the buttons' data, where telegram allows 64 bytes with everything else. one too long for that has no pages
export function replyMatches(ctx: IncomingCommand, ownerId: number, text: string, list: Listed[]) {
  const arg = `${ownerId}:${text}`
  const size = Buffer.byteLength(arg) <= 24 ? PAGE_SIZE : MAX_FOLDERS
  return replyPage(ctx, 'pastas', arg, renderMatches(text, list, 0, size, repliesIn(ctx.locale)))
}

export async function matchesPage(arg: string, page: number, authorId: string, platform: Platform) {
  const [ownerId] = arg.split(':', 1)
  const [owner, viewer] = await Promise.all([UsersDB.getUserById(toId(ownerId!)), UsersDB.getUserByPlatformAccount(platform, authorId)])
  if (!owner || !viewer || !UsersDB.isViewable(viewer.id, owner)) return null
  return renderMatches(arg.slice(ownerId!.length + 1), await FoldersDB.list(owner.id), page, PAGE_SIZE, await repliesFor(platform, authorId))
}

// the author's pasta named at the start of what they typed, or by all of it. answers when it isn't clear which
export async function ownFolder(ctx: IncomingCommand, whole = false) {
  const { platform, author } = ctx.message
  const { t } = repliesIn(ctx.locale)
  const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!user) return
  const list = await FoldersDB.list(user.id)
  const { folder, id, rest, several } = splitFolder(ctx.args.join(' '), list, whole)
  if (folder) return { user, folder, rest }
  if (several) await replyMatches(ctx, user.id, several, list)
  else await reply(ctx, id !== undefined && await FoldersDB.get(id) ? t.folder.notYours : t.folder.notFound)
}

type Owner = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>

export async function renderFolder(folder: Folder, owner: Owner, viewerId: number, page: number, { t, pick, pageOf }: Replies) {
  const kind = itemsOf(folder)
  const texts = t.folder[kind.what]
  const ids = await FoldersDB.getItemIds(folder.id)
  const [found, owned] = await Promise.all([kind.byIds(ids), kind.owned(viewerId, ids)])
  const byId = new Map(found.map(item => [item.id, item]))
  const itemsOn = (n: number) => ids.slice(n * PAGE_SIZE, (n + 1) * PAGE_SIZE).flatMap(id => byId.get(id) ?? [])
  const totalPages = Math.max(1, Math.ceil(ids.length / PAGE_SIZE))

  const contentOf = (n: number) => {
    const footer = [pageOf(n, totalPages), viewerId === owner.id && `${EMOJI.browse} ${fill(texts.howTo, { id: folder.id })}`].filter(Boolean).join('\n')
    return [
      `📁 \`${folder.id}\`. **${folderName(folder)}**\n👤 ${escapeMarkdown(owner.displayName)}`,
      playerMarkdown(folder.text),
      `${EMOJI.dice} ${fill(pick(texts.count, ids.length), { count: ids.length })}`,
      itemsOn(n).map(item => item.line(owned.get(item.id) ?? 0)).join('\n') || t.folder.empty,
      footer,
    ].filter(Boolean).join('\n\n')
  }

  const colors = folder.darkColor && folder.lightColor ? [folder.darkColor, folder.lightColor] as [string, string] : undefined
  // the same for every page: a message with a picture can't become one without it when the page turns
  const fits = Array.from({ length: totalPages }, (_, n) => contentOf(n)).every(c => c.replace(/[*_`\\]/g, '').length <= MAX_CAPTION)
  return { content: contentOf(page), photoUrl: fits ? await pictureOf(itemsOn(page), folder.kind === 'discoteca', colors) : undefined, hasNext: page < totalPages - 1, totalPages }
}

export async function folderPage(id: number, page: number, authorId: string, platform: Platform) {
  const [folder, viewer] = await Promise.all([FoldersDB.get(id), UsersDB.getUserByPlatformAccount(platform, authorId)])
  const owner = folder && await UsersDB.getUserById(folder.userId)
  if (!owner || !viewer || !UsersDB.isViewable(viewer.id, owner)) return null
  return renderFolder(folder, owner, viewer.id, page, await repliesFor(platform, authorId))
}
