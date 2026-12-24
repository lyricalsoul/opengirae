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

// a pasta's name can have spaces, so the longest one that starts the text wins and the rest is for the command
export function splitFolder<T extends Named>(raw: string, list: T[]): { folder?: T; id?: number; rest: string } {
  const typed = raw.trim()
  const start = (words: number) => typed.match(new RegExp(`^(?:\\S+\\s*){${words}}`))?.[0]
  const matches = list.flatMap(folder => {
    const begin = start(folder.name.split(' ').length)
    return begin && normalizeText(begin.trim().replace(/\s+/g, ' ')) === normalizeText(folder.name) ? [{ folder, rest: typed.slice(begin.length) }] : []
  })
  const longest = matches.sort((a, b) => b.folder.name.length - a.folder.name.length)[0]
  if (longest) return longest
  const id = typed.match(/^(\d+)(?:\s+|$)/)
  return id ? { folder: list.find(f => f.id === toId(id[1]!)), id: toId(id[1]!), rest: typed.slice(id[0].length) } : { rest: typed }
}

// the author's pasta named at the start of what they typed. answers when there is none
export async function ownFolder(ctx: IncomingCommand) {
  const { platform, author } = ctx.message
  const { t } = repliesIn(ctx.locale)
  const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
  if (!user) return
  const { folder, id, rest } = splitFolder(ctx.args.join(' '), await FoldersDB.list(user.id))
  if (folder) return { user, folder, rest }
  await reply(ctx, id !== undefined && await FoldersDB.get(id) ? t.folder.notYours : t.folder.notFound)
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
