import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { escapeMarkdown, playerMarkdown } from '@girae/common/utilities/markdown'
import { normalizeText } from '@girae/common/utilities/normalizeText'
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

type Split<T> = { folder?: T; id?: number; rest: string; several?: T[] }

const plain = (text: string) => normalizeText(text.trim().replace(/\s+/g, ' '))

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
    const several = list.filter(f => ` ${normalizeText(f.name)}`.includes(` ${plain(start)}`))
    if (several.length) return { folder: several.length === 1 ? several[0] : undefined, several, rest: typed.slice(start.length) }
  }
  return { rest: typed }
}

type Listed = Named & { kind: Folder['kind']; count: number }

export const folderLines = (list: Listed[], { t, pick }: Pick<Replies, 't' | 'pick'>) =>
  list.map(f => `\`${f.id}\`. **${folderName(f)}** — ${fill(pick(t.folder[itemsOf(f).what].listed, f.count), { count: f.count })}`).join('\n')

// the author's pasta named at the start of what they typed, or by all of it. answers when it isn't clear which
export async function ownFolder(ctx: IncomingCommand, whole = false) {
  const { platform, author } = ctx.message
  const say = repliesIn(ctx.locale)
  const { t } = say
  const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!user) return
  const { folder, id, rest, several } = splitFolder(ctx.args.join(' '), await FoldersDB.list(user.id), whole)
  if (folder) return { user, folder, rest }
  await reply(ctx, several ? fill(t.folder.several, { list: folderLines(several, say) })
    : id !== undefined && await FoldersDB.get(id) ? t.folder.notYours : t.folder.notFound)
}

type Owner = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>

export async function renderFolder(folder: Folder, owner: Owner, viewerId: number, page: number, { t, pick, pageOf }: Replies) {
  const kind = itemsOf(folder)
  const texts = t.folder[kind.what]
  const ids = await FoldersDB.getItemIds(folder.id)
  const shown = ids.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const [found, owned] = await Promise.all([kind.byIds(shown), kind.owned(viewerId, shown)])
  const byId = new Map(found.map(item => [item.id, item]))
  const items = shown.flatMap(id => byId.get(id) ?? [])
  const totalPages = Math.max(1, Math.ceil(ids.length / PAGE_SIZE))

  const footer = [pageOf(page, totalPages), viewerId === owner.id && `${EMOJI.browse} ${fill(texts.howTo, { id: folder.id })}`].filter(Boolean).join('\n')
  const content = [
    `📁 \`${folder.id}\`. **${folderName(folder)}**\n👤 ${escapeMarkdown(owner.displayName)}`,
    playerMarkdown(folder.text),
    `${EMOJI.dice} ${fill(pick(texts.count, ids.length), { count: ids.length })}`,
    items.map(item => item.line(owned.get(item.id) ?? 0)).join('\n') || t.folder.empty,
    footer,
  ].filter(Boolean).join('\n\n')

  const colors = folder.darkColor && folder.lightColor ? [folder.darkColor, folder.lightColor] as [string, string] : undefined
  const fits = content.replace(/[*_`\\]/g, '').length <= MAX_CAPTION
  return { content, photoUrl: fits ? await pictureOf(items, folder.kind === 'discoteca', colors) : undefined, hasNext: page < totalPages - 1, totalPages }
}

export async function folderPage(id: number, page: number, authorId: string, platform: Platform) {
  const [folder, viewer] = await Promise.all([FoldersDB.get(id), UsersDB.getUserByPlatformAccount(platform, authorId)])
  const owner = folder && await UsersDB.getUserById(folder.userId)
  if (!owner || !viewer || !UsersDB.isViewable(viewer.id, owner)) return null
  return renderFolder(folder, owner, viewer.id, page, await repliesFor(platform, authorId))
}
