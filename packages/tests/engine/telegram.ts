import { TelegramClient } from 'telegramsjs'
import { current, record, changed, now, timed } from './trace'

export const BOT_ID = '1'

export interface ChatMessage {
  id: string
  chatId: string
  from: 'user' | 'bot'
  name: string
  userId: string
  html: string
  media?: { kind: 'photo' | 'video' | 'audio' | 'file'; url: string; title?: string }
  buttons?: { text: string; data?: string; url?: string }[][]
  event?: string
  replyTo?: string
  edited?: boolean
  deleted?: boolean
  popup?: string
}

export interface SentMessage {
  method: string
  [key: string]: any
}

// every call telegram accepted, in order and with camelCase keys, for tests to look at
export const sentMessages: SentMessage[] = []
// what a chat looks like after those calls
export const messages: ChatMessage[] = []
// which message each pending click came from, so the popup shows up under it
export const clicks = new Map<string, string>()

// starts from the clock so ids from an earlier run, still in redis, never match a new message
let lastId = Math.floor(Date.now() / 1000)

export function addMessage(m: Omit<ChatMessage, 'id'>): ChatMessage {
  const message = { id: String(++lastId), ...m }
  messages.push(message)
  if (messages.length > 400) messages.shift()
  changed()
  return message
}

const fail = (description: string, code = 400): never => {
  throw Object.assign(new Error(`Bad Request: ${description}`), { code })
}

const TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'ins', 's', 'strike', 'del', 'a', 'code', 'pre', 'blockquote', 'tg-emoji', 'tg-spoiler', 'span'])

function checkText(html: string, limit: number, tooLong: string): string {
  for (const [, tag] of html.matchAll(/<\/?([a-z][\w-]*)/gi)) {
    if (!TAGS.has(tag!.toLowerCase())) fail(`can't parse entities: Unsupported start tag "${tag}"`)
  }
  const visible = html.replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#\d+|#x[\da-f]+);/gi, '.')
  if (visible.length > limit) fail(tooLong)
  return html
}

const text = (p: any) => checkText(p.text || fail('message text is empty'), 4096, 'message is too long')
const caption = (html?: string) => checkText(html ?? '', 1024, 'message caption is too long')

function buttons(markup: any): ChatMessage['buttons'] {
  return markup?.inline_keyboard?.map((row: any[]) => row.map(b => {
    if (Buffer.byteLength(b.callback_data ?? '') > 64) fail(`BUTTON_DATA_INVALID (${b.callback_data})`)
    return { text: b.text, data: b.callback_data, url: b.url }
  }))
}

function media(kind: 'photo' | 'video' | 'audio', source: unknown, title?: string): ChatMessage['media'] {
  if (typeof source === 'string' && /^https?:/.test(source)) return { kind, url: source, title }
  // file ids only mean something to telegram, and a raw upload would bloat every state update
  return { kind: 'file', url: '', title: title ?? `${kind}, not playable here` }
}

// the bot stores the file ids of what it sent, so only runs that clean up after themselves should hand them out
let fileIds = false

const raw = (m: ChatMessage) => ({
  message_id: Number(m.id),
  date: Math.floor(Date.now() / 1000),
  chat: { id: Number(m.chatId), type: m.chatId.startsWith('-') ? 'supergroup' : 'private' },
  from: { id: Number(BOT_ID), is_bot: true, first_name: 'Giraê' },
  ...(fileIds && m.media?.title !== undefined && { audio: { file_id: `file-${m.id}`, file_unique_id: `unique-${m.id}`, duration: 1 } }),
})

const withPhoto = (message: ReturnType<typeof raw>) =>
  fileIds ? { ...message, photo: ['small', 'photo'].map(size => ({ file_id: `${size}-${message.message_id}` })) } : message

function post(p: any, html: string, file?: ChatMessage['media']) {
  // reply parameters arrive as a json string on media sends
  const reply = typeof p.reply_parameters === 'string' ? JSON.parse(p.reply_parameters) : p.reply_parameters
  return raw(addMessage({
    chatId: String(p.chat_id), from: 'bot', name: 'Giraê', userId: BOT_ID,
    html, media: file, buttons: buttons(p.reply_markup), event: current()?.id,
    replyTo: reply && String(reply.message_id),
  }))
}

const find = (p: any) => messages.find(m => m.id === String(p.message_id) && m.chatId === String(p.chat_id) && !m.deleted)

function edit(p: any, change: Partial<ChatMessage>) {
  const m = find(p) ?? fail('message to edit not found')
  const next = { html: m.html, media: m.media, ...change, buttons: buttons(p.reply_markup) }
  if (JSON.stringify([m.html, m.media, m.buttons]) === JSON.stringify([next.html, next.media, next.buttons])) fail('message is not modified')
  Object.assign(m, next, { edited: true })
  changed()
  return raw(m)
}

const METHODS: Record<string, (p: any) => any> = {
  getMe: () => ({ id: Number(BOT_ID), is_bot: true, first_name: 'Giraê', username: 'test-bot' }),
  getChatMember: p => ({ status: 'member', user: { id: Number(p.user_id), is_bot: false, first_name: 'x' } }),
  getUserProfilePhotos: () => ({ total_count: 0, photos: [] }),
  sendMessage: p => post(p, text(p)),
  sendPhoto: p => withPhoto(post(p, caption(p.caption), media('photo', p.photo))),
  sendAnimation: p => post(p, caption(p.caption), media('video', p.animation)),
  sendVideo: p => post(p, caption(p.caption), media('video', p.video)),
  sendAudio: p => post(p, caption(p.caption), media('audio', p.audio, [p.performer, p.title].filter(Boolean).join(', '))),
  editMessageText: p => {
    if (find(p)?.media) fail('there is no text in the message to edit')
    return edit(p, { html: text(p) })
  },
  editMessageCaption: p => {
    if (find(p) && !find(p)!.media) fail('there is no caption in the message to edit')
    return edit(p, { html: caption(p.caption) })
  },
  editMessageMedia: p => edit(p, { html: caption(p.media.caption), media: media(p.media.type === 'photo' ? 'photo' : 'video', p.media.media) }),
  deleteMessage: p => {
    const m = find(p) ?? fail('message to delete not found')
    m.deleted = true
    changed()
    return true
  },
  answerCallbackQuery: p => {
    const content = p.text ?? ''
    if (content.length > 200) fail('MESSAGE_TOO_LONG')
    const m = messages.find(m => m.id === clicks.get(p.callback_query_id))
    clicks.delete(p.callback_query_id)
    if (m && content) {
      m.popup = content
      changed()
    }
    return true
  },
}

export function callTelegram(method: string, params: any = {}): any {
  const result = (METHODS[method] ?? (() => fail(`the fake Telegram does not know ${method}, add it to METHODS`, 404)))(params)
  if (!method.startsWith('get')) {
    const camelCase = Object.entries(params).map(([key, value]) => [key.replace(/_(\w)/g, (_, c) => c.toUpperCase()), value])
    sentMessages.push({ method, ...Object.fromEntries(camelCase), id: String(result.message_id) })
  }
  return result
}

const LABELS: Record<string, string> = { answerCallbackQuery: 'Answered click', deleteMessage: 'Deleted message' }

function tracedCall(method: string, params: any) {
  const event = current()
  if (!event || method.startsWith('get')) return callTelegram(method, params)

  const start = now()
  const length = (params.text ?? params.caption ?? params.media?.caption ?? '').length
  const what = LABELS[method] ?? (method.startsWith('edit') ? 'Edited message' : 'Sent reply')
  try {
    const result = callTelegram(method, params)
    if (method === 'answerCallbackQuery' && params.text && !event.ran) event.flag = 'refused'
    // every click gets an answer, only the ones with a popup are worth a row
    if (method !== 'answerCallbackQuery' || length) record(event, { what, detail: `${method}, ${length} characters`, start, ms: now() - start })
    return result
  } catch (e: any) {
    event.error = e.message
    event.flag = /too long/i.test(e.message) ? 'too long' : 'failed'
    record(event, { what, detail: `${method}: ${e.message}`, start, ms: now() - start, kind: 'bad' })
    throw e
  }
}

// uploads arrive as a form: nested fields are json, and "attach://x" points at the file in field x
function readBody(body: any) {
  if (!(body instanceof FormData)) return JSON.parse(body ?? '{}')
  const params: any = Object.fromEntries((body as any).entries())
  for (const key of ['media', 'reply_markup']) if (typeof params[key] === 'string') params[key] = JSON.parse(params[key])
  const attached = /^attach:\/\/(.+)/.exec(params.media?.media)?.[1]
  if (attached) params.media.media = params[attached] ?? fail('file attached to the media is missing')
  return params
}

// every TelegramClient in this process, the answerer's included, talks to the functions above
export function installTelegram(options: { fileIds?: boolean } = {}) {
  fileIds = !!options.fileIds
  const rest = Object.getPrototypeOf(new TelegramClient('1:local').rest)
  rest.request = async (method: string, params: any = {}) => {
    // its multipart stream never finishes on bun 1.4, even when the media is only a file id
    if (['photo', 'video', 'animation', 'audio', 'media'].some(key => key in params)) throw new Error(`${method} can't send media through telegramsjs, use callApi`)
    return tracedCall(method, params)
  }

  const realFetch = globalThis.fetch
  globalThis.fetch = Object.assign(async (input: any, init?: any) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (/(^|\.)discord(app)?\.com$/.test(url.hostname)) throw new Error('tests and the playground never contact Discord')
    if (url.hostname !== 'api.telegram.org') return current() ? timed('Request', url.host + url.pathname, undefined, () => realFetch(input, init)) : realFetch(input, init)
    try {
      return Response.json({ ok: true, result: tracedCall(url.pathname.split('/').pop()!, readBody(init?.body)) })
    } catch (e: any) {
      return Response.json({ ok: false, error_code: e.code, description: e.message })
    }
  }, { preconnect: realFetch.preconnect })
}
