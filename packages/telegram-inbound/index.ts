import type { MessageChat, Message } from '@girae/common/commands/types'
import { TelegramClient } from 'telegramsjs'
import { processCommand, hasPendingText } from '@girae/common/inbound/handler'
import { processCallback } from '@girae/common/inbound/callback'
import { info, error } from '@girae/common/logger'
import { UsersDB } from '@girae/database/users'
import { commandQueue, responseQueue } from '@girae/common/queue'
import { refreshAvatar } from '@girae/common/avatarRefresh'
import { healthResponse, startHealthServer } from '@girae/common/health'
import { isFromTelegram, webhookSecret } from './webhook'
import { buildReplyTo, resolveMedia } from './replyTo'
import { withCustomEmojiTags, withFormatting } from './customEmoji'

const tg = new TelegramClient(process.env.TELEGRAM_TOKEN!)

tg.on('ready', () => info('telegram-inbound', `logged in as @${tg.user?.username}`))

const refreshAvatarIfStale = (telegramId: string, displayName: string, language?: string) => refreshAvatar(tg, telegramId, displayName, { language })

const stripBotMention = (content: string): string | null => {
  if (!content.startsWith('/')) return content
  const spaceIndex = content.indexOf(' ')
  const firstToken = spaceIndex === -1 ? content : content.slice(0, spaceIndex)
  const atIndex = firstToken.indexOf('@')
  if (atIndex === -1) return content

  const mentionedUsername = firstToken.slice(atIndex + 1)
  if (mentionedUsername.toLowerCase() !== tg.user?.username?.toLowerCase()) return null

  return firstToken.slice(0, atIndex) + content.slice(firstToken.length)
}

const ADDCARD_CHAT_IDS = [
  ['-1004377125716', '89'],
]
const ADDBG_CHAT_ID = [['-1004377125716', '91']]
const CARDIMG_FROM_CAPTION_CHAT_IDS = [[]]
const isLocalDevelopment = !!process.env.LOCAL_DEVELOPMENT

tg.on('message', async (msg) => {
  let content = withCustomEmojiTags(msg.content, msg.entities) ?? withCustomEmojiTags(msg.caption, msg.captionEntities)

  // a gif is msg.animation, not msg.photo - must count here too
  const hasMedia = !!msg.photo?.length || !!msg.animation

  const matchingChat = ADDCARD_CHAT_IDS.find(([chatId, threadId]) => String(msg.chat?.id) === chatId && String(msg.threadId) === threadId)
  if (matchingChat && msg.inTopic && hasMedia && !isLocalDevelopment) {
    content = `/addcard ${content ?? ''}`.trim()
  }

  const matchingBg = ADDBG_CHAT_ID.find(([chatId, threadId]) => String(msg.chat?.id) === chatId && String(msg.threadId) === threadId)
  if (matchingBg && msg.inTopic && hasMedia && !isLocalDevelopment) {
    content = `/addbg ${content ?? ''}`.trim()
  }

  const matchingCardImgCaption = CARDIMG_FROM_CAPTION_CHAT_IDS.find(([chatId, threadId]) => String(msg.chat?.id) === chatId && String(msg.threadId) === threadId)
  if (matchingCardImgCaption && msg.inTopic && hasMedia) {
    content = `/cardimgfromcaption ${content ?? ''}`.trim()
  }

  if (content) {
    const stripped = stripBotMention(content)
    if (stripped === null) return
    content = stripped
  }
  if (!msg.author) return
  if (!content && !msg.photo?.length && !msg.animation) return

  const chat: MessageChat = {
    id: String(msg.chat!.id),
    title: msg.chat!.title || 'DM',
    threadId: msg.threadId ? String(msg.threadId) : undefined,
  }

  const authorId = msg.author.id.toString()
  UsersDB.touchUsername('telegram', authorId, msg.author.username, msg.author.firstName, undefined, msg.author.language).catch(() => undefined)

  // most group messages are just people talking: nothing waits on them, so skip the file lookups and don't hold up the next update
  if (!content?.startsWith('/') && !(await hasPendingText(chat.id, authorId))) {
    refreshAvatarIfStale(authorId, msg.author.firstName, msg.author.language).catch(e => error('telegram-inbound', `could not refresh ${authorId}: ${e}`))
    return
  }

  const replyTo = await buildReplyTo(msg, chat)

  const m: Message = {
    content: content ?? '',
    formatted: withFormatting(msg.content, msg.entities) ?? withFormatting(msg.caption, msg.captionEntities),
    id: String(msg.id),
    author: {
      id: authorId,
      name: msg.author!.firstName,
      avatarUrl: '',
      language: msg.author.language,
    },
    chat,
    timestamp: new Date(msg.createdTimestamp),
    platform: 'telegram',
    replyTo,
    ...await resolveMedia(msg)
  }

  await refreshAvatarIfStale(m.author.id, m.author.name, m.author.language)

  await processCommand(m)
})

tg.on('callbackQuery', async (data) => {
  if (!data.data) return
  await refreshAvatarIfStale(data.author.id.toString(), data.author.firstName, data.author.language)

  await processCallback(
    data.data,
    data.author.id.toString(),
    data.id,
    'telegram',
    data.message?.chat?.id?.toString(),
    data.message?.id?.toString(),
    data.author.firstName
  )
})

const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL

if (webhookUrl) {
  info('telegram-inbound', `registering webhook at ${webhookUrl}`)

  const path = new URL(webhookUrl).pathname || '/'
  const secretToken = webhookSecret(process.env.TELEGRAM_TOKEN!)
  const port = parseInt(process.env.PORT ?? '8080', 10)

  await tg.setWebhook({
    url: webhookUrl,
    secretToken,
    maxConnections: 100,
  })
  tg.user = await tg.getMe()
  tg.readyTimestamp = Date.now()
  tg.emit('ready', tg)

  Bun.serve({
    port,
    hostname: '0.0.0.0',
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === '/health') return healthResponse()
      if (url.pathname !== path) return new Response(null, { status: 404 })
      if (!isFromTelegram(req, secretToken)) {
        return new Response(null, { status: 403 })
      }

      // unfortunately we need to await the json() call or bun will
      // flush out the request body before we can parse it
      let update: any
      try {
        update = await req.json()
      } catch (err) {
        error('telegram-inbound', `failed to parse webhook update: ${err}`)
        return new Response(null, { status: 415 })
      }

      tg.worker.processUpdate(update)
      return new Response('OK', { status: 200 })
    },
  })
} else {
  info('telegram-inbound', 'TELEGRAM_WEBHOOK_URL not set, falling back to long polling')
  startHealthServer(parseInt(process.env.PORT ?? '8080', 10))
  const dropPendingUpdates = !!process.env.POLL_DROP_PENDING_UPDATES
  if (dropPendingUpdates) {
    info('telegram-inbound', 'POLL_DROP_PENDING_UPDATES set, dropping pending updates and queued commands on start')
    await commandQueue.drain(true)
    await responseQueue.drain(true)
    tg.polling.offset = 2147483647
    // somehow none of this works...
    // TODO: figure out why telegramjs is trash
  }
  await tg.login({ polling: { dropPendingUpdates, offset: 2147483647 } })
}
