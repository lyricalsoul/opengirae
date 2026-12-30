import { createRestManager } from '@discordeno/rest'
import { MessageComponentTypes, ButtonStyles, InteractionResponseTypes, MessageFlags } from '@discordeno/types'
import type { PendingResponse } from '@girae/common/commands/types'
import { withTimeouts } from '@girae/common/discordRest'
import { error, warn } from '@girae/common/logger'
import type { SendResult } from '../handler'

export const manager = withTimeouts(createRestManager({
  token: process.env.DISCORD_TOKEN!,
}))

const BRAND_COLOR = 0xFF94DB

function hexToDiscordColor(hex?: string): number {
  const parsed = hex ? parseInt(hex.replace('#', ''), 16) : NaN
  return Number.isNaN(parsed) ? BRAND_COLOR : parsed
}

function unescapeHtmlEntities(text?: string): string | undefined {
  return text?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

const BUTTON_COLOR_STYLES: Record<string, ButtonStyles> = {
  secondary: ButtonStyles.Secondary,
  success: ButtonStyles.Success,
  danger: ButtonStyles.Danger,
  primary: ButtonStyles.Primary,
}

const MAX_ROWS = 5
const MAX_PER_ROW = 5
const MAX_LABEL = 80
const MAX_DESCRIPTION = 4096
const MAX_FILE_BYTES = 20 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 30_000

const chunk = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

function buildComponents(buttons: PendingResponse['buttons'] = []) {
  // telegram takes far more rows than discord, which refuses the whole message
  const split = buttons.flatMap(row => chunk(row, MAX_PER_ROW))
  const rows = split.length > MAX_ROWS ? chunk(buttons.flat(), MAX_PER_ROW).slice(0, MAX_ROWS) : split
  return rows.map(row => ({
    type: MessageComponentTypes.ActionRow,
    components: row.map(b => ({
      type: MessageComponentTypes.Button,
      label: b.text.slice(0, MAX_LABEL),
      ...(b.url ? { style: ButtonStyles.Link, url: b.url } : { style: BUTTON_COLOR_STYLES[b.color ?? 'primary'], customId: b.callbackData }),
    })),
  })) as any
}

const extensionOf = (url: string) => /\.(png|jpe?g|webp|gif|mp4|webm)(\?|#|$)/i.exec(url)?.[1]?.toLowerCase()

async function download(url: string): Promise<Blob | undefined> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    if (blob.size > MAX_FILE_BYTES) throw new Error(`${blob.size} bytes is over the limit`)
    return blob
  } catch (e) {
    warn('answerer', `Failed to fetch Discord attachment from ${url}, falling back to direct URL: ${e}`)
    return undefined
  }
}

async function buildMessage({ content, photoUrl, isVideo, embedColor, buttons }: PendingResponse) {
  const extension = photoUrl && extensionOf(photoUrl)
  // an embed only shows pictures: a video goes next to it, as a file or as a link discord plays
  const video = !!photoUrl && (isVideo || extension === 'mp4' || extension === 'webm')
  const blob = photoUrl ? await download(photoUrl) : undefined
  const name = video ? `video.${extension === 'webm' ? 'webm' : 'mp4'}` : `image.${extension ?? 'png'}`
  const embeds = [{
    description: unescapeHtmlEntities(content?.replace(/<tg-emoji[^>]*>(.*?)<\/tg-emoji>/gs, '$1'))?.slice(0, MAX_DESCRIPTION),
    color: hexToDiscordColor(embedColor),
    image: photoUrl && !video ? { url: blob ? `attachment://${name}` : photoUrl } : undefined,
    timestamp: new Date().toISOString(),
    footer: { text: 'Giraê' },
  }]
  return { content: video && !blob ? photoUrl : '', embeds, files: blob ? [{ blob, name }] : undefined, components: buildComponents(buttons) }
}

// without the list, an edit keeps the old files next to the new one, until there are too many and discord refuses it
const buildEdit = async (response: PendingResponse) => {
  const message = await buildMessage(response)
  return { ...message, attachments: (message.files ?? []).map(({ name }, id) => ({ id, filename: name })) } as any
}

const channelOf = async ({ chatId, chatIsUser }: PendingResponse) => chatIsUser ? (await manager.getDmChannel(BigInt(chatId))).id : BigInt(chatId)

function splitInteractionId(callbackQueryId: string): { interactionId: bigint; token: string } {
  const sep = callbackQueryId.indexOf(':')
  return { interactionId: BigInt(callbackQueryId.slice(0, sep)), token: callbackQueryId.slice(sep + 1) }
}

export async function sendDiscordAnswer(response: PendingResponse): Promise<SendResult | undefined> {
  try {
    return await send(response)
  } catch (e) {
    // the library's message is always the same, and the reason is in the cause
    const { cause, message } = e as { cause?: { status?: number; body?: string; error?: string }; message: string }
    if (!cause?.status) throw e
    throw new Error(`${message} ${cause.status} ${cause.body ?? cause.error ?? ''}`.slice(0, 500), { cause })
  }
}

async function send(response: PendingResponse): Promise<SendResult | undefined> {
  switch (response.method) {
    case 'sendMessage':
    case 'sendPhoto':
    case 'sendVideo':
    case 'sendAnimation': {
      const msg = await manager.sendMessage(await channelOf(response), {
        ...await buildMessage(response),
        ...(response.replyToMessageId ? {
          messageReference: {
            messageId: BigInt(response.replyToMessageId),
            failIfNotExists: false,
          }
        } : {}),
      })
      return { messageId: String(msg.id) }
    }
    case 'editMessageText':
    case 'editMessageCaption':
    case 'editMessageMedia': {
      const message = await buildEdit(response)
      // a token works for 15 minutes after the command or the click, which is acknowledged first. after that only the message itself can be edited
      const token = response.interactionToken ?? (response.callbackQueryId && splitInteractionId(response.callbackQueryId).token)
      const edited = token ? await manager.editOriginalInteractionResponse(token, message).catch((e) => {
        warn('answerer', `Could not edit through the interaction, editing message ${response.messageId} instead: ${Bun.inspect(e?.cause)}`)
      }) : undefined
      if (edited) return { messageId: String(edited.id) }

      const msg = await manager.editMessage(await channelOf(response), BigInt(response.messageId!), message)
      return { messageId: String(msg.id) }
    }
    case 'deleteMessage':
      await manager.deleteMessage(await channelOf(response), BigInt(response.messageId!))
      return
    case 'answerCallbackQuery': {
      const { interactionId, token } = splitInteractionId(response.callbackQueryId!)
      if (response.content) {
        await manager.sendInteractionResponse(interactionId, token, {
          type: InteractionResponseTypes.ChannelMessageWithSource,
          data: { content: unescapeHtmlEntities(response.content), flags: MessageFlags.Ephemeral },
        })
      } else {
        await manager.sendInteractionResponse(interactionId, token, {
          type: InteractionResponseTypes.DeferredUpdateMessage,
        })
      }
      return
    }
    default:
      error('answerer', `Unimplemented Discord method: ${response.method}`)
      throw new Error(`Unimplemented Discord method: ${response.method}`)
  }
}
