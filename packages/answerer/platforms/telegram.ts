import { TelegramClient } from 'telegramsjs'
import type { PendingResponse } from '@girae/common/commands/types'
import { error, warn } from '@girae/common/logger'
import { parseMediaRef, resolveFilePath } from '@girae/common/media/mediaRef'
import { marked } from 'marked'
import type { SendResult } from '../handler'
import { findGeneratedMedia, forgetFileId, rememberFileId, videoSize } from './generatedMedia'

const tg = new TelegramClient(process.env.TELEGRAM_TOKEN!)

async function processMarkdown(text?: string): Promise<string | undefined> {
  if (!text) return undefined;

  const html = await marked.parseInline(text, { gfm: true });

  return (html as string).trim();
}

function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const isAnimatedMediaUrl = (url: string) => /\.(gif|mp4|webm)(\?|#|$)/i.test(url)

// Telegram's two failure messages for a URL that isn't a valid silent animation.
export const isRetriableAsVideo = (e: any) =>
  /failed to get http url content|wrong type of the web page content/i.test(e?.message ?? '')

function buildReplyParameters(replyToMessageId?: string): { replyParameters?: any } {
  return replyToMessageId ? { replyParameters: { message_id: replyToMessageId, allow_sending_without_reply: false } } : {}
}

function buildReplyMarkup(buttons?: PendingResponse['buttons']) {
  if (!buttons?.length) return {}
  return {
    replyMarkup: {
      inline_keyboard: buttons.map(row => row.map(b => {
        const btn: any = { text: b.text }
        if (b.callbackData) btn.callback_data = b.callbackData
        if (b.url) btn.url = b.url
        return btn
      }))
    }
  }
}

type Upload = { data: Blob; name: string }

// media goes through here, never through telegramsjs: its multipart stream hangs on bun 1.4
async function callApi(method: string, params: Record<string, unknown>, uploads: Record<string, Upload | undefined> = {}): Promise<any> {
  const files = Object.entries(uploads).filter((entry): entry is [string, Upload] => !!entry[1])
  let body: FormData | string = JSON.stringify(params)
  if (files.length) {
    body = new FormData()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) body.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
    }
    for (const [field, { data, name }] of files) body.set(field, data, name)
  }
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/${method}`, {
    method: 'POST',
    headers: typeof body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    body,
  })
  const json: any = await res.json()
  if (json.ok) return json.result
  // must carry .parameters/.code like telegramsjs's HTTPResponseError, or the rate-limit retry in answerer/index.ts never fires
  throw Object.assign(new Error(json.description), { parameters: json.parameters, code: json.error_code })
}

const SEND_METHODS = { photo: 'sendPhoto', video: 'sendVideo', animation: 'sendAnimation' }

async function download(url: string): Promise<Blob> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`download of ${url} failed with ${res.status}`)
  return res.blob()
}

// sends or edits a photo, video or animation
async function sendMedia(response: PendingResponse, type: keyof typeof SEND_METHODS, caption?: string): Promise<SendResult> {
  const isEdit = response.method === 'editMessageMedia'
  const generated = await findGeneratedMedia(response.photoUrl!)
  const upload = generated?.source instanceof Blob ? generated.source : undefined
  const media = upload ? 'attach://file' : generated?.source ?? response.photoUrl!
  const captionFields = { caption, parse_mode: 'HTML' }
  const size = upload && type !== 'photo' ? await videoSize(upload) : undefined

  const params: Record<string, unknown> = {
    chat_id: response.chatId,
    reply_markup: buildReplyMarkup(response.buttons).replyMarkup,
    ...(isEdit
      ? { message_id: Number(response.messageId), media: { type, media, ...size, ...captionFields } }
      : {
        message_thread_id: response.threadId,
        reply_parameters: buildReplyParameters(response.replyToMessageId).replyParameters,
        [type]: media,
        ...size,
        ...captionFields,
      }),
  }

  try {
    const result = await callApi(isEdit ? 'editMessageMedia' : SEND_METHODS[type], params,
      upload && { [isEdit ? 'file' : type]: { data: upload, name: generated!.name } })
    const fileId = (result.photo?.at(-1) ?? result[type])?.file_id
    if (upload && fileId) await rememberFileId(generated!.name, fileId)
    return { messageId: String(result.message_id ?? response.messageId) }
  } catch (e) {
    // it may be the id telegram refused; the retry uploads the file again
    if (generated && !upload) await forgetFileId(generated.name)
    throw e
  }
}

async function sendAudio(response: PendingResponse, audio: string | Blob, caption?: string): Promise<SendResult> {
  const isUpload = audio instanceof Blob
  const { performer, title, thumbnailUrl } = response.audio ?? {}
  // telegram only takes a cover next to an upload, and the song matters more than its cover
  const cover = isUpload && thumbnailUrl
    ? await download(thumbnailUrl).catch(e => { warn('answerer', `sending audio without its cover: ${e.message}`) })
    : undefined
  const result = await callApi('sendAudio', {
    chat_id: response.chatId,
    message_thread_id: response.threadId,
    audio: isUpload ? undefined : audio,
    thumbnail: cover && 'attach://cover',
    caption,
    parse_mode: 'HTML',
    performer,
    title,
    reply_parameters: buildReplyParameters(response.replyToMessageId).replyParameters,
    reply_markup: buildReplyMarkup(response.buttons).replyMarkup,
  }, {
    audio: isUpload ? { data: audio, name: 'audio.mp3' } : undefined,
    cover: cover ? { data: cover, name: 'cover.jpg' } : undefined,
  })
  return { messageId: String(result.message_id), telegramFileId: result.audio?.file_id, telegramFileUniqueId: result.audio?.file_unique_id }
}

// telegram's cap on a media caption (plain messages allow 4096). It counts the visible text, without the tags
const MAX_CAPTION_LENGTH = 1024
const visibleLength = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&#?\w+;/g, '_').length

async function sendText(response: PendingResponse, text = '', options: { disableNotification?: boolean } = {}): Promise<SendResult> {
  const msg = await tg.sendMessage({
    chatId: response.chatId,
    messageThreadId: response.threadId,
    text,
    parseMode: 'HTML',
    ...options,
    ...buildReplyParameters(response.replyToMessageId),
    ...buildReplyMarkup(response.buttons)
  })
  return { messageId: msg.id }
}

export async function sendTelegramAnswer(response: PendingResponse): Promise<SendResult | undefined> {
  const formattedContent = await processMarkdown(response.content);

  switch (response.method) {
    case 'sendMessage': {
      return sendText(response, formattedContent, { disableNotification: !response.sound })
    }
    case 'editMessageMedia': {
      const photoUrl = response.photoUrl
      if (!photoUrl || !isValidHttpUrl(photoUrl)) {
        warn('answerer', `editMessageMedia received invalid URL, falling back to editMessageText: ${photoUrl}`)
        const result = await tg.editMessageText({
          chatId: response.chatId,
          messageId: response.messageId!,
          text: formattedContent!,
          parseMode: 'HTML',
          ...buildReplyMarkup(response.buttons)
        })
        return { messageId: result === true ? response.messageId : result.id }
      }
      return sendMedia(response, response.isVideo ? 'video' : isAnimatedMediaUrl(photoUrl) ? 'animation' : 'photo', formattedContent)
    }
    case 'editMessageCaption': {
      const result = await tg.editMessageCaption({
        chatId: response.chatId,
        messageId: response.messageId!,
        caption: formattedContent,
        parseMode: 'HTML',
        ...buildReplyMarkup(response.buttons)
      })
      return { messageId: result === true ? response.messageId : result.id }
    }
    case 'editMessageText': {
      try {
        const result = await tg.editMessageText({
          chatId: response.chatId,
          messageId: response.messageId!,
          text: formattedContent!,
          parseMode: 'HTML',
          ...buildReplyMarkup(response.buttons)
        })
        return { messageId: result === true ? response.messageId : result.id }
      } catch (e: any) {
        if (!/no text in the message to edit/i.test(e?.message ?? '')) throw e
        warn('answerer', `editMessageText rejected message ${response.messageId} as having no text, retrying as editMessageCaption`)
        const result = await tg.editMessageCaption({
          chatId: response.chatId,
          messageId: response.messageId!,
          caption: formattedContent,
          parseMode: 'HTML',
          ...buildReplyMarkup(response.buttons)
        })
        return { messageId: result === true ? response.messageId : result.id }
      }
    }
    case 'sendPhoto': {
      const photoUrl = response.photoUrl!
      if (!isValidHttpUrl(photoUrl)) {
        warn('answerer', `sendPhoto received invalid URL, falling back to sendMessage: ${photoUrl}`)
        return sendText(response, formattedContent)
      }
      if (visibleLength(formattedContent ?? '') > MAX_CAPTION_LENGTH) {
        // over the caption cap telegram rejects the whole send, so the photo goes bare and the text follows as its own message (which keeps the buttons)
        await sendMedia({ ...response, buttons: undefined }, 'photo')
        return sendText({ ...response, replyToMessageId: undefined }, formattedContent)
      }
      return sendMedia(response, 'photo', formattedContent)
    }
    case 'sendAnimation': {
      const animationUrl = response.photoUrl!
      if (!isValidHttpUrl(animationUrl)) {
        warn('answerer', `sendAnimation received invalid URL, falling back to sendMessage: ${animationUrl}`)
        return sendText(response, formattedContent)
      }
      try {
        return await sendMedia(response, 'animation', formattedContent)
      } catch (e: any) {
        // real video (has audio) misclassified upstream as an animation - retry as sendVideo.
        if (!isRetriableAsVideo(e)) throw e
        warn('answerer', `sendAnimation rejected ${animationUrl} as wrong type, retrying as sendVideo: ${e.message}`)
        return sendMedia(response, 'video', formattedContent)
      }
    }
    case 'sendVideo': {
      const videoUrl = response.photoUrl!
      if (!isValidHttpUrl(videoUrl)) {
        warn('answerer', `sendVideo received invalid URL, falling back to sendMessage: ${videoUrl}`)
        return sendText(response, formattedContent)
      }
      return sendMedia(response, 'video', formattedContent)
    }
    case 'sendAudio': {
      if (response.audioFileId) return sendAudio(response, response.audioFileId, formattedContent)

      const audioUrl = response.audioUrl!
      if (!isValidHttpUrl(audioUrl) && !audioUrl.startsWith('file://')) {
        warn('answerer', `sendAudio received invalid reference, falling back to sendMessage: ${audioUrl}`)
        return sendText(response, formattedContent)
      }

      // a URL-based `audio` drops performer/title/cover - only a real upload keeps them
      if (!audioUrl.startsWith('file://')) return sendAudio(response, await download(audioUrl), formattedContent)

      const ref = parseMediaRef(audioUrl)
      if (ref.kind !== 'file') throw new Error(`unreachable: ${audioUrl} parsed as non-file ref`)
      // telegram-volume zero-copy send is deferred until the local bot-api server exists
      const file = Bun.file(resolveFilePath(ref))
      if (!(await file.exists()) || file.size === 0) {
        warn('answerer', `sendAudio: scratch file missing or empty at ${resolveFilePath(ref)} (SCRATCH_DIR not shared with the writer, or cleaned up already?), falling back to sendMessage`)
        return sendText(response, formattedContent)
      }
      return sendAudio(response, file, formattedContent)
    }
    case 'deleteMessage':
      await tg.deleteMessage(response.chatId,
        Number(response.messageId!))
      return
    case 'answerCallbackQuery':
      await tg.answerCallbackQuery({
        callbackQueryId: response.callbackQueryId!,
        text: response.content,
        showAlert: !!response.content,
      })
      return
    default:
      error('answerer', `Unimplemented Telegram method: ${response.method}`)
      throw new Error(`Unimplemented Telegram method: ${response.method}`)
  }
}
