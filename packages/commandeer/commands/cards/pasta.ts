import { DBOS } from '@dbos-inc/dbos-sdk'
import { Command, CommandArgument, CommandArgumentType, Page, Subcommand } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown, playerMarkdown } from '@girae/common/utilities/markdown'
import { cleanFolderName, FOLDER_ACTIONS, folderNameProblem, MAX_FOLDER_ITEMS, MAX_FOLDER_NAME, MAX_FOLDER_TEXT, MAX_FOLDERS } from '@girae/database/folderRules'
import { FoldersDB } from '@girae/database/folders'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { EMOJI } from '../../constants'
import { appLink } from '../../services/botInfo'
import { resolveIdQuantities, toId } from '../../services/commandArguments'
import { commandText, subText } from '../../services/commandText'
import { folderLines, folderName, folderPage, itemsOf, matchesPage, ownFolder, renderFolder, replyMatches, splitFolder } from '../../services/folders'
import { confirmByAuthor } from '../../services/prompts'

const [CREATE, ...createAliases] = FOLDER_ACTIONS.create
const [ADD, ...addAliases] = FOLDER_ACTIONS.add
const [REMOVE, ...removeAliases] = FOLDER_ACTIONS.remove
const [TEXT, ...textAliases] = FOLDER_ACTIONS.text
const [DELETE, ...deleteAliases] = FOLDER_ACTIONS.delete

// these give discord its options. what was typed is read whole, because a pasta's name can have spaces
const FOLDER = { name: 'pasta', type: CommandArgumentType.STRING, description: 'Nome ou ID da pasta' } as const
const ITEMS = { name: 'itens', type: CommandArgumentType.STRING, description: 'IDs ou nome do que entra ou sai', nullable: true } as const

const ids = (list: number[]) => list.map(id => `\`${id}\``).join(', ')

// the same last words of the message, with their formatting
function asTyped(rest: string, formatted?: string) {
  const words = rest.match(/\S+/g)?.length
  if (!formatted || !words) return rest
  return formatted.slice([...formatted.matchAll(/\S+/g)].at(-words)?.index).trim()
}

export default class PastaCommand extends Command {
  static override info = {
    name: 'pasta',
    ...commandText('pasta'),
    aliases: ['pastas', 'lista', 'listas', 'folder', 'folders'],
    discordEntrypointName: 'ver',
  }

  @CommandArgument([{ ...FOLDER, nullable: true }])
  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    const { t } = say
    const { platform, author, replyTo } = ctx.message
    const viewer = await UsersDB.getUserByPlatformAccount(platform, author.id)
    if (!viewer) return
    const target = replyTo ? await UsersDB.getUserByPlatformAccount(platform, replyTo.author.id) : viewer
    if (!target || !UsersDB.isViewable(viewer.id, target)) {
      await reply(ctx, target ? t.folder.private : t.common.targetNeverUsed)
      return
    }

    const self = target.id === viewer.id
    const list = await FoldersDB.list(target.id)
    const raw = ctx.args.join(' ').trim()
    if (raw) {
      const { folder: named, id, several } = splitFolder(raw, list, true)
      if (several) {
        await replyMatches(ctx, target.id, several, list)
        return
      }
      const folder = await FoldersDB.get(named?.id ?? id ?? 0)
      const owner = folder && (folder.userId === target.id ? target : await UsersDB.getUserById(folder.userId))
      if (!owner) await reply(ctx, self ? t.folder.notFound : t.folder.theirsNotFound)
      else if (!UsersDB.isViewable(viewer.id, owner)) await reply(ctx, t.folder.private)
      else await replyPage(ctx, 'pasta', String(folder.id), await renderFolder(folder, owner, viewer.id, 0, say))
      return
    }

    const name = escapeMarkdown(target.displayName)
    if (list.length === 0) {
      await reply(ctx, self ? t.folder.noneMine : fill(t.folder.noneTheirs, { name }))
      return
    }
    await reply(ctx, {
      content: `${self ? t.folder.mine : fill(t.folder.theirs, { name })}\n\n${folderLines(list, say)}\n\n${EMOJI.browse} ${t.folder.howToOpen}${self ? ` ${t.folder.howToCreate}` : ''}`,
      buttons: self && platform === 'telegram' ? [{ text: t.folder.editInApp, url: await appLink('pastas') }] : undefined,
    })
  }

  @CommandArgument([{ name: 'nome', type: CommandArgumentType.STRING, description: 'Nome da pasta' }])
  @Subcommand({ name: CREATE, aliases: createAliases, description: subText('pasta', CREATE) })
  static async create(ctx: IncomingCommand) {
    const { t } = repliesIn(ctx.locale)
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return
    const name = cleanFolderName(ctx.args.join(' '))
    const problem = folderNameProblem(name)
    if (problem) {
      await reply(ctx, problem === 'reserved' ? t.folder.nameReserved : fill(t.folder.nameLength, { max: MAX_FOLDER_NAME }))
      return
    }
    const made = await FoldersDB.create(user.id, { name })
    const shown = escapeMarkdown(name)
    if (made.ok) await reply(ctx, fill(t.folder.created, { name: shown, id: made.folder.id }))
    else if (made.reason === 'name_taken') await reply(ctx, fill(t.folder.nameTaken, { name: shown, id: made.id }))
    else await reply(ctx, fill(t.folder.tooMany, { max: MAX_FOLDERS }))
  }

  @CommandArgument([FOLDER, ITEMS])
  @Subcommand({ name: ADD, aliases: addAliases, description: subText('pasta', ADD) })
  static async add(ctx: IncomingCommand) {
    const { t } = repliesIn(ctx.locale)
    const found = await PastaCommand.folderAndItems(ctx, 'whichToAdd')
    if (!found) return
    const { user, folder, kind, picked, name } = found
    const result = await FoldersDB.addItems(user.id, folder.id, picked)
    if (!result.ok) {
      await reply(ctx, result.reason === 'unknown' ? fill(t.folder[kind.what].unknownIds, { ids: ids(result.ids) })
        : result.reason === 'full' ? fill(t.folder.full, { max: MAX_FOLDER_ITEMS, name, count: result.count })
        : t.folder.notFound)
      return
    }
    const items = new Map((await kind.byIds(picked)).map(item => [item.id, item]))
    if (picked.length === 1) {
      await reply(ctx, fill(result.added.length ? t.folder.added : t.folder.already, { item: escapeMarkdown(items.get(picked[0]!)?.name ?? '?'), name }))
      return
    }
    const section = (title: string, list: number[]) => list.length ? `${title}\n${list.map(id => items.get(id)?.label).join('\n')}` : ''
    await reply(ctx, [`📁 **${name}**`, section(t.folder.addedMany, result.added), section(t.folder.alreadyMany, picked.filter(id => !result.added.includes(id)))].filter(Boolean).join('\n\n'))
  }

  @CommandArgument([FOLDER, ITEMS])
  @Subcommand({ name: REMOVE, aliases: removeAliases, description: subText('pasta', REMOVE) })
  static async take(ctx: IncomingCommand) {
    const { t } = repliesIn(ctx.locale)
    const found = await PastaCommand.folderAndItems(ctx, 'whichToRemove')
    if (!found) return
    const { user, folder, kind, picked, name } = found
    const removed = await FoldersDB.removeItems(user.id, folder.id, picked)
    if (removed.length === 0) {
      await reply(ctx, fill(t.folder[kind.what].notInside, { name }))
      return
    }
    const items = await kind.byIds(removed)
    await reply(ctx, removed.length === 1
      ? fill(t.folder.removed, { item: escapeMarkdown(items[0]?.name ?? '?'), name })
      : `📁 **${name}**\n\n${t.folder.removedMany}\n${items.map(item => item.label).join('\n')}`)
  }

  @CommandArgument([FOLDER, { name: 'texto', type: CommandArgumentType.STRING, description: 'O novo texto, ou nada para ficar sem', nullable: true }])
  @Subcommand({ name: TEXT, aliases: textAliases, description: subText('pasta', TEXT) })
  static async setText(ctx: IncomingCommand) {
    const found = await ownFolder(ctx)
    if (!found) return
    const { t } = repliesIn(ctx.locale)
    const text = asTyped(found.rest.trim(), ctx.message.formatted)
    if (text.length > MAX_FOLDER_TEXT) {
      await reply(ctx, fill(t.folder.textLength, { max: MAX_FOLDER_TEXT, count: text.length }))
      return
    }
    await FoldersDB.update(found.user.id, found.folder.id, { text })
    await reply(ctx, fill(text ? t.folder.newText : t.folder.textCleared, { name: folderName(found.folder), text: playerMarkdown(text) }))
  }

  @DBOS.workflow()
  @CommandArgument([FOLDER])
  @Subcommand({ name: DELETE, aliases: deleteAliases, description: subText('pasta', DELETE), isWorkflow: true })
  static async delete(ctx: IncomingCommand) {
    // "apagar gostosos antigos" isn't the pasta "gostosos"
    const found = await ownFolder(ctx, true)
    if (!found) return
    const { t, pick } = repliesIn(ctx.locale)
    const { user, folder } = found
    const name = folderName(folder)
    const items = fill(pick(t.folder[itemsOf(folder).what].listed, folder.count), { count: `**${folder.count}**` })
    if (!await confirmByAuthor(ctx, 'pasta:delete', { content: fill(t.folder.ask, { name, items }), danger: true })) return
    await reply(ctx, await FoldersDB.remove(user.id, folder.id) ? fill(t.folder.gone, { name }) : t.folder.notFound)
  }

  // "Teste de numero 2 1563 1564" is a pasta and two ids. answers when any of it is wrong
  private static async folderAndItems(ctx: IncomingCommand, hint: 'whichToAdd' | 'whichToRemove') {
    const found = await ownFolder(ctx)
    if (!found) return
    const kind = itemsOf(found.folder)
    const name = folderName(found.folder)
    if (!found.rest) {
      await reply(ctx, fill(repliesIn(ctx.locale).t.folder[hint], { name, id: found.folder.id }))
      return
    }
    const picked = await resolveIdQuantities(found.rest, kind.resolve, ctx.locale)
    if (picked.ok) return { ...found, kind, picked: [...picked.quantities.keys()], name }
    if (picked.message) await reply(ctx, picked.message)
  }

  @Page({ name: 'pasta' })
  static async pastaPage(arg: string, page: number, authorId: string, platform: Platform) {
    return folderPage(toId(arg), page, authorId, platform)
  }

  @Page({ name: 'pastas', restricted: true })
  static async matchesPage(arg: string, page: number, authorId: string, platform: Platform) {
    return matchesPage(arg, page, authorId, platform)
  }
}
