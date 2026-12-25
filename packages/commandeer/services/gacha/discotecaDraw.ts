import { DBOS } from '@dbos-inc/dbos-sdk'
import { GachaLogic, type DrawUpgrades } from '@girae/database/gacha'
import { DiscotecaDB } from '@girae/database/discoteca'
import { UsersDB } from '@girae/database/users'
import { DISCOTECA_GENRES_ON_DRAW, DRAW_TIMEOUT_SECONDS } from '@girae/database/constants'
import { reply, buildInteractiveButtons } from '@girae/common/dbos/messaging'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { repliesIn } from '@girae/common/replies'
import { TYPE_EMOJI } from '../labels'
import { updateGirarStep } from './girarClaim'
import { emitDiscoNew } from '../../loaders/hooks'
import { outOfDrawsMessage } from './outOfDraws'
import type { IncomingCommand } from '@girae/common/commands/types'

const GENRE_SELECTED_EVENT = 'discotecaGenreSelected'

interface DiscotecaGenreOption {
  id: number
  name: string
  emoji: string
}

export async function runDiscotecaDraw(
  ctx: IncomingCommand,
  user: { id: number; luckModifier: number; notifyDrawsFull: boolean } & DrawUpgrades,
  authorId: string,
  chatId: string,
  messageId: string | undefined,
): Promise<void> {
  const say = repliesIn(ctx.locale)
  const { t } = say
  const [albumPool, singlePool] = await Promise.all([
    GachaLogic.getDiscotecaSubcategoriesForDraw(true),
    GachaLogic.getDiscotecaSubcategoriesForDraw(false),
  ])

  const albumGenres = GachaLogic.selectSubcategories(albumPool, DISCOTECA_GENRES_ON_DRAW, user.luckModifier)
  const singleGenres = GachaLogic.selectSubcategories(singlePool, DISCOTECA_GENRES_ON_DRAW, user.luckModifier)

  if (albumGenres.length === 0 && singleGenres.length === 0) {
    await reply(ctx, { content: t.girar.discoteca.empty, editMessageId: messageId })
    return
  }

  if (!(await UsersDB.consumeDraw(user.id))) {
    await reply(ctx, outOfDrawsMessage(say, user))
    return
  }

  const albumOptions: DiscotecaGenreOption[] = albumGenres.map(g => ({ id: g.id, name: g.name, emoji: '💽' }))
  const singleOptions: DiscotecaGenreOption[] = singleGenres.map(g => ({ id: g.id, name: g.name, emoji: '🎵' }))

  const options: { title: string; data: number }[] = []
  const rows: number[] = []
  const rowCount = Math.max(albumOptions.length, singleOptions.length)
  for (let i = 0; i < rowCount; i++) {
    let cols = 0
    if (albumOptions[i]) { options.push({ title: `${albumOptions[i]!.emoji} ${albumOptions[i]!.name}`, data: albumOptions[i]!.id }); cols++ }
    if (singleOptions[i]) { options.push({ title: `${singleOptions[i]!.emoji} ${singleOptions[i]!.name}`, data: singleOptions[i]!.id }); cols++ }
    rows.push(cols)
  }

  const genreContent = t.girar.discoteca.pickGenre

  await reply(ctx, {
    content: genreContent,
    eventName: GENRE_SELECTED_EVENT,
    restricted: 'author',
    options,
    rows,
    editMessageId: messageId,
  })
  await updateGirarStep(authorId, chatId, ctx.workflowIDToBeAssigned, {
    content: genreContent,
    buttons: buildInteractiveButtons(ctx.workflowIDToBeAssigned, GENRE_SELECTED_EVENT, options, rows),
  })

  const genreSelection = await DBOS.recv<{ value: number, messageId?: string }>(GENRE_SELECTED_EVENT, DRAW_TIMEOUT_SECONDS)
  if (!genreSelection?.value) {
    await reply(ctx, t.girar.expired)
    return
  }
  const subcategoryId = genreSelection.value
  const resultMessageId = genreSelection.messageId ?? messageId

  const chosenGenre = [...albumOptions, ...singleOptions].find(g => g.id === subcategoryId)

  const entryPool = await GachaLogic.getDiscotecaEntriesForDraw(subcategoryId)
  const drawnEntry = GachaLogic.selectCard(entryPool, user.luckModifier, user)

  if (!drawnEntry) {
    await reply(ctx, { content: t.girar.discoteca.noEntries, editMessageId: resultMessageId })
    return
  }

  const [gain, details] = await Promise.all([
    DiscotecaDB.addUserDiscoteca(user.id, drawnEntry.id),
    DiscotecaDB.getEntryWithDetails(drawnEntry.id),
  ])
  if (!details) return

  const typeEmoji = TYPE_EMOJI[details.type]
  const photoUrl = details.type === 'album' ? (details.animatedArtworkUrl ?? details.artworkUrl) : details.artworkUrl

  const text = `${t.girar.won}

${details.rarityEmoji} \`${details.id}\`. **${escapeMarkdown(details.name)}**
${typeEmoji} _${escapeMarkdown(details.artistName)}_ — ${escapeMarkdown(chosenGenre?.name ?? '')}

👾 \`${user.id}\`. ${mention(ctx.message.platform, ctx.message.author.id, ctx.message.author.name)} (\`${gain.newCount}x\`)`

  await reply(ctx, {
    content: text,
    photoUrl: photoUrl ?? undefined,
    editMessageId: resultMessageId,
  })
  await emitDiscoNew(user.id, authorId, ctx.message.author.name, ctx.message.platform, [gain])
}
