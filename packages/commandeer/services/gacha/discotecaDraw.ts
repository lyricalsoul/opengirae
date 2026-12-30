import { DBOS } from '@dbos-inc/dbos-sdk'
import { DISCOTECA_CATEGORY_ID, DRAW_TIMEOUT_SECONDS } from '@girae/database/constants'
import { reply, buildInteractiveButtons } from '@girae/common/dbos/messaging'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { repliesIn } from '@girae/common/replies'
import { TYPE_EMOJI } from '../labels'
import { drawEntry, rollAndSpend, type Drawer } from './draw'
import { updateGirarStep } from './girarClaim'
import { emitDiscoNew } from '../../loaders/hooks'
import { outOfDrawsMessage } from './outOfDraws'
import type { IncomingCommand } from '@girae/common/commands/types'

const GENRE_SELECTED_EVENT = 'discotecaGenreSelected'

export async function runDiscotecaDraw(
  ctx: IncomingCommand,
  user: Drawer & { notifyDrawsFull: boolean },
  authorId: string,
  chatId: string,
  messageId: string | undefined,
): Promise<void> {
  const say = repliesIn(ctx.locale)
  const { t } = say
  const rolled = await rollAndSpend(user, DISCOTECA_CATEGORY_ID)
  if (rolled.state !== 'ok') {
    await reply(ctx, rolled.state === 'spent' ? outOfDrawsMessage(say, user) : { content: t.girar.discoteca.empty, editMessageId: messageId })
    return
  }
  const albumOptions = rolled.options.filter(g => g.entryType === 'album')
  const singleOptions = rolled.options.filter(g => g.entryType === 'single')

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

  const chosenGenre = rolled.options.find(g => g.id === subcategoryId)

  const drawn = await drawEntry(user, subcategoryId)
  if (!drawn) {
    await reply(ctx, { content: t.girar.discoteca.noEntries, editMessageId: resultMessageId })
    return
  }
  const { gain, details } = drawn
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
