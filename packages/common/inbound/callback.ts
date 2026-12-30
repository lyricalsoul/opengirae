import type { StoredStep, Message, IncomingCommand, PendingResponse, Platform } from '../commands/types'
import { repliesFor } from '../replies'
import { UsersDB } from '@girae/database/users'
import { rawClient, resumeQueue, quickViewQueue, pageQueue, commandQueue, responseQueueOf } from '../queue'

const ackCallback = (platform: Platform, callbackQueryId: string, content: string) =>
  responseQueueOf(platform).add('answerCallbackQuery', {
    method: 'answerCallbackQuery',
    callbackQueryId,
    content,
    chatId: '',
    platform,
  } satisfies PendingResponse)

// telegram refuses a longer alert, and the click would spin forever
const MAX_ALERT_LENGTH = 200

// cmd:name:arg1,arg2 simulates the clicker typing `/name arg1 arg2`
export function parseCommandButton(callbackData: string): { name: string; args: string[] } | undefined {
  const [, name, args = ''] = /^cmd:([^:]+)(?::(.*))?$/s.exec(callbackData) ?? []
  return name ? { name, args: args.split(',').filter(Boolean) } : undefined
}

export async function processCallback(
  callbackData: string,
  clickerUserId: string,
  callbackQueryId: string,
  platform: Platform,
  chatId?: string,
  messageId?: string,
  clickerName?: string,
): Promise<unknown> {
  // a click we don't understand comes from an old message. every click needs an answer, or the app shows it as loading and then failed
  const expired = async () => ackCallback(platform, callbackQueryId, (await repliesFor(platform, clickerUserId)).t.common.actionExpired)

  if (callbackData.startsWith('cmd:')) {
    const command = parseCommandButton(callbackData)
    if (!command || !chatId) return expired()
    const { name, args } = command

    const message: Message = {
      id: messageId ?? Bun.randomUUIDv7(),
      author: { id: clickerUserId, name: clickerName ?? 'unknown', avatarUrl: '' },
      chat: { id: chatId, title: '' },
      content: `/${name} ${args.join(' ')}`.trim(),
      timestamp: new Date(),
      platform,
    }

    await commandQueue.add('executeCommand', {
      name,
      args,
      message,
      workflowIDToBeAssigned: Bun.randomUUIDv7(),
    } satisfies IncomingCommand)
    await ackCallback(platform, callbackQueryId, '')
    return
  }

  // executeCommand refuses the cmd: ones above (all but /start, as when typed), and nothing after the queues checks.
  // here and not in the workers, so a refused click doesn't use up the prompt
  const clicker = await UsersDB.findAccount(platform, clickerUserId)
  if (clicker?.isBanned) {
    const text = clicker.banMessage || (await repliesFor(platform, clickerUserId)).t.common.banned
    return ackCallback(platform, callbackQueryId, text.slice(0, MAX_ALERT_LENGTH))
  }

  // quick views (qv:handler:arg) answer directly via answerCallbackQuery w no workflow needed
  if (callbackData.startsWith('qv:')) {
    const rest = callbackData.slice(3)
    const sep = rest.indexOf(':')
    if (sep === -1) return expired()
    const handler = rest.slice(0, sep)
    const arg = rest.slice(sep + 1)
    if (!handler) return expired()

    await quickViewQueue.add('quickview', { handler, arg, callbackQueryId, clickerUserId, chatId, platform })
    return
  }

  // pages (pg:handler:page:authorId:arg) re-render the message in place w no workflow
  if (callbackData.startsWith('pg:')) {
    const parts = callbackData.slice(3).split(':')
    const [handler, pageStr, authorId, ...argParts] = parts
    const page = parseInt(pageStr ?? '', 10)
    const arg = argParts.join(':')
    if (!handler || isNaN(page) || !authorId || !chatId || !messageId) return expired()

    await pageQueue.add('page', { handler, page, authorId, arg, clickerUserId, chatId, messageId, callbackQueryId, platform })
    return
  }

  const dotIndex = callbackData.indexOf('.')
  const lastDot = callbackData.lastIndexOf('.')
  if (dotIndex === -1 || dotIndex === lastDot) return expired()

  const workflowID = callbackData.slice(0, dotIndex)
  const eventName = callbackData.slice(dotIndex + 1, lastDot)
  const optionIndex = callbackData.slice(lastDot + 1)

  if (!workflowID || !eventName || !optionIndex) return expired()

  const redisKey = `workflow:${workflowID}`
  const raw = await rawClient.hGet(redisKey, eventName)

  if (!raw) return expired()

  const step: StoredStep = JSON.parse(raw)

  if (step.restricted === 'author' && !step.authorIds.includes(clickerUserId)) {
    await ackCallback(platform, callbackQueryId, (await repliesFor(platform, clickerUserId)).t.common.notYourCommand)
    return
  }

  const selected = step.options.find(o => o.id === optionIndex)
  // hDel's count decides who won a double click: only one of them may resume the workflow
  const accepted = selected && (step.multiUse || await rawClient.hDel(redisKey, eventName) === 1)
  if (!accepted) {
    await ackCallback(platform, callbackQueryId, '')
    return
  }

  await Promise.all([
    resumeQueue.add('resume', {
      workflowID,
      eventName,
      value: selected.data,
      messageId,
      clickerUserId,
    }),

    ackCallback(platform, callbackQueryId, ''),
  ])
}
