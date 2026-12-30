import { DBOS } from "@dbos-inc/dbos-sdk"
import type { IncomingCommand, InlineReplyOptions, PendingResponse, StoredStep, ButtonColor, InlineOption } from "../commands/types"
import { QueueEvents, type Queue } from "bullmq"
import { connection, responseQueue, discordResponseQueue, responseQueueOf, rawClient } from "../queue"
import { groups } from "../utilities/groups"
import { error as logError } from "../logger"
import { db } from "@girae/database/index"
import { users, userProfiles, linkedAccounts } from "@girae/database/schemas/users"
import { discotecaEntries } from "@girae/database/schemas/discoteca"
import { eq, and } from "drizzle-orm"
import { maybeStep } from "./maybeStep"

// how long a caller waits to learn the sent message's id. The job itself isn't cancelled - a rate-limited message still goes out, just later.
const REPLY_WAIT_MS = 60_000

let replyEvents: Map<Queue, QueueEvents> | undefined

// commandeer calls this on boot, so the first reply doesn't race the listener. The inbounders import this file through the commands but never wait for a reply, and an idle listener there once used a whole cpu core.
export const listenForReplies = () => replyEvents ??= new Map([responseQueue, discordResponseQueue].map(queue => [queue, new QueueEvents(queue.name, { connection })]))

async function settleReply(queue: Queue, job: Awaited<ReturnType<Queue['add']>>): Promise<string | undefined> {
    try {
        const result = await job.waitUntilFinished(listenForReplies().get(queue)!, REPLY_WAIT_MS) as
            { messageId?: string; telegramFileId?: string; telegramFileUniqueId?: string } | undefined
        const audioEntryId = (job.data as { audio?: { entryId?: number } }).audio?.entryId
        if (audioEntryId && result?.telegramFileId && result.telegramFileUniqueId) {
            // raw db call, not maybeTransaction - a transaction can't run inside reply()'s own DBOS step
            await db.update(discotecaEntries)
                .set({ telegramFileId: result.telegramFileId, telegramFileUniqueId: result.telegramFileUniqueId })
                .where(eq(discotecaEntries.id, audioEntryId))
        }
        return result?.messageId
    } catch (e) {
        logError('messaging', `reply job ${job.id} failed: ${e}`)
        return undefined
    }
}

export interface ButtonSpec {
    text: string;
    callbackData?: string;
    url?: string;
    color?: ButtonColor;
    quickView?: { handler: string; arg: string };
    page?: { handler: string; arg: string; page: number };
    // simulates a command `/name arg1 arg2...`
    runCommand?: { name: string; args: string[] };
}

export const toPageButton = (handler: string, b: { text: string; arg: string; page: number }): ButtonSpec =>
    ({ text: b.text, page: { handler, arg: b.arg, page: b.page } })

export function pageNavSteps(page: number, hasNext: boolean, totalPages: number | undefined): { text: string; page: number }[] {
    const lastPage = (totalPages ?? 1) - 1
    return [
        ...(page > 1 ? [{ text: '⏮️', page: 0 }] : []),
        ...(page > 0 ? [{ text: '⬅️', page: page - 1 }] : []),
        ...(hasNext ? [{ text: '➡️', page: page + 1 }] : []),
        ...(lastPage - page > 1 ? [{ text: '⏭️', page: lastPage }] : []),
    ]
}

export function pageNavRow(handler: string, arg: string, page: number, hasNext: boolean, totalPages: number | undefined): ButtonSpec[] {
    return pageNavSteps(page, hasNext, totalPages).map(s => toPageButton(handler, { text: s.text, arg, page: s.page }))
}

export interface PageView {
    content: string
    photoUrl?: string
    isVideo?: boolean
    hasNext: boolean
    totalPages?: number
    extraRows?: { text: string; arg: string; page: number }[][]
}

// sends the first page of what a @Page handler renders, with its buttons
export function replyPage(cmd: IncomingCommand, handler: string, arg: string, { content, photoUrl, isVideo, hasNext, totalPages, extraRows = [] }: PageView) {
    const buttonRows = [...extraRows.map(row => row.map(b => toPageButton(handler, b))), pageNavRow(handler, arg, 0, hasNext, totalPages)].filter(row => row.length > 0)
    return reply(cmd, { content, photoUrl, isVideo, buttonRows: buttonRows.length ? buttonRows : undefined })
}

export type MessageReply = string | {
    content?: string;
    photoUrl?: string;
    // forces sendVideo instead of the extension-sniffed sendPhoto/sendAnimation.
    isVideo?: boolean;
    audioUrl?: string;
    audioFileId?: string;
    audio?: { entryId: number; performer?: string; title?: string; thumbnailUrl?: string };
    editMessageId?: string;
    buttons?: ButtonSpec[];
    buttonRows?: ButtonSpec[][];
    captionOnly?: boolean;
    // plays the notification sound: text messages are silent without it.
    sound?: boolean;
}

const WORKFLOW_TTL_SECONDS = 1 * 60 * 60
const PENDING_TEXT_TTL_SECONDS = 1 * 60 * 60

const RESPONSE_JOB_OPTIONS = { attempts: 3, backoff: { type: 'exponential', delay: 1000 } } as const

const SLOW_SEND_PRIORITY = 10
const SLOW_SEND_METHODS = new Set<PendingResponse['method']>(['sendPhoto', 'sendVideo', 'sendAnimation', 'sendAudio', 'editMessageMedia'])
export const responseJobOptions = (method: PendingResponse['method']) =>
    SLOW_SEND_METHODS.has(method) ? { ...RESPONSE_JOB_OPTIONS, priority: SLOW_SEND_PRIORITY } : RESPONSE_JOB_OPTIONS

const isAnimatedMediaUrl = (url?: string) => !!url && /\.(gif|mp4|webm)(\?|#|$)/i.test(url)

async function getEmbedColor(cmd: IncomingCommand): Promise<string | undefined> {
    if (cmd.message.platform !== 'discord') return undefined
    const [row] = await db
        .select({ favoriteColor: userProfiles.favoriteColor })
        .from(userProfiles)
        .innerJoin(users, eq(userProfiles.userId, users.id))
        .innerJoin(linkedAccounts, eq(linkedAccounts.userId, users.id))
        .where(and(eq(linkedAccounts.platform, 'discord'), eq(linkedAccounts.platformId, cmd.message.author.id)))
        .limit(1)
    return row?.favoriteColor
}

export function buildInteractiveButtons(workflowID: string, eventName: string, options: InlineOption[], rows?: number[]): ButtonSpec[][] {
    const flatButtons = options.map((o, i) => ({
        text: o.title,
        callbackData: `${workflowID}.${eventName}.${i}`,
        color: o.color,
    }))
    return rows ? groups(flatButtons, rows) : [flatButtons]
}

const resolveButton = (cmd: IncomingCommand, b: ButtonSpec) => ({
    text: b.text,
    url: b.url,
    color: b.color,
    callbackData: b.quickView
        ? `qv:${b.quickView.handler}:${b.quickView.arg}`
        : b.page
            ? `pg:${b.page.handler}:${b.page.page}:${cmd.message.author.id}:${b.page.arg}`
            : b.runCommand
                ? `cmd:${b.runCommand.name}:${b.runCommand.args.join(',')}`
                : b.callbackData,
})

// a real channel never has the id of who is talking in it: only the messages the bot starts do
const isDiscordDm = ({ message }: IncomingCommand) => message.platform === 'discord' && message.chat.id === message.author.id || undefined

export const reply = maybeStep('reply', async (cmd: IncomingCommand, content: MessageReply | InlineReplyOptions): Promise<string | undefined> => {
    // an account made on the site has no chat, and the telegram queue would try its id for a minute
    if (cmd.message.platform === 'web') return undefined
    const queue = responseQueueOf(cmd.message.platform)
    if (typeof content === 'string' || !('options' in content)) {
        const {
            content: text, photoUrl, isVideo, audioUrl, audioFileId, audio, editMessageId, captionOnly, sound, buttons: singleRow, buttonRows,
        } = typeof content === 'string' ? { content } as Exclude<MessageReply, string> : content;
        const buttons = (buttonRows ?? (singleRow && [singleRow]))?.map(row => row.map(b => resolveButton(cmd, b)));

        const targetMessageId = editMessageId ?? (cmd.message.platform === 'discord' ? cmd.message.id : undefined);
        const interactionToken = targetMessageId === cmd.message.id ? cmd.message.interactionToken : undefined;

        let method: PendingResponse['method'] = 'sendMessage';
        if (targetMessageId) {
            method = photoUrl ? (captionOnly ? 'editMessageCaption' : 'editMessageMedia') : 'editMessageText';
        } else if (audioUrl || audioFileId) {
            method = 'sendAudio';
        } else if (photoUrl) {
            method = isVideo ? 'sendVideo' : isAnimatedMediaUrl(photoUrl) ? 'sendAnimation' : 'sendPhoto';
        }

        const job = await queue.add('sendMessage', {
            method,
            chatId: cmd.message.chat.id,
            chatIsUser: isDiscordDm(cmd),
            content: text,
            photoUrl,
            isVideo,
            audioUrl,
            audioFileId,
            audio,
            messageId: targetMessageId,
            replyToMessageId: targetMessageId ? undefined : cmd.message.id,
            threadId: targetMessageId ? undefined : cmd.message.chat.threadId,
            platform: cmd.message.platform,
            sound,
            buttons,
            interactionToken,
            embedColor: await getEmbedColor(cmd),
        } satisfies PendingResponse, responseJobOptions(method))
        return settleReply(queue, job)
    }

    const stored: StoredStep = {
        options: content.options.map((o, i) => ({ id: String(i), data: o.data })),
        authorIds: content.authorIds ?? [cmd.message.author.id],
        restricted: content.restricted,
        multiUse: content.multiUse ?? false,
    }
    const redisKey = `workflow:${cmd.workflowIDToBeAssigned}`
    await rawClient.hSet(redisKey, content.eventName, JSON.stringify(stored))
    await rawClient.expire(redisKey, WORKFLOW_TTL_SECONDS)

    const buttons = buildInteractiveButtons(cmd.workflowIDToBeAssigned, content.eventName, content.options, content.rows)

    const targetMessageId = content.editMessageId ?? (cmd.message.platform === 'discord' ? cmd.message.id : undefined);
    const interactionToken = targetMessageId === cmd.message.id ? cmd.message.interactionToken : undefined;

    const method: PendingResponse['method'] = targetMessageId
        ? (content.photoUrl ? 'editMessageMedia' : 'editMessageText')
        : content.photoUrl
            ? (isAnimatedMediaUrl(content.photoUrl) ? 'sendAnimation' : 'sendPhoto')
            : 'sendMessage';

    const job = await queue.add('sendMessage', {
        method,
        chatId: cmd.message.chat.id,
        chatIsUser: isDiscordDm(cmd),
        content: content.content,
        photoUrl: content.photoUrl,
        messageId: targetMessageId,
        replyToMessageId: targetMessageId ? undefined : cmd.message.id,
        threadId: targetMessageId ? undefined : cmd.message.chat.threadId,
        platform: cmd.message.platform,
        buttons,
        interactionToken,
        embedColor: await getEmbedColor(cmd),
    } satisfies PendingResponse, responseJobOptions(method))
    return settleReply(queue, job)
})

export const awaitTextReply = maybeStep('awaitTextReply', async (cmd: IncomingCommand, eventName: string) => {
    const key = `pendingText:${cmd.message.chat.id}:${cmd.message.author.id}`
    await rawClient.set(key, JSON.stringify({
        workflowID: cmd.workflowIDToBeAssigned,
        eventName,
    }), { EX: PENDING_TEXT_TTL_SECONDS })
})

export const deleteMsg = maybeStep('deleteMsg', async (cmd: IncomingCommand, messageId: string) => {
    await responseQueueOf(cmd.message.platform).add('sendMessage', {
        method: 'deleteMessage',
        chatId: cmd.message.chat.id,
        chatIsUser: isDiscordDm(cmd),
        messageId,
        platform: cmd.message.platform,
    } satisfies PendingResponse, responseJobOptions('deleteMessage'))
})

// waits for a prompt's answer for as long as its buttons work; a bare DBOS.recv gives up after 60s. null = it expired.
export const recvPrompt = <T>(eventName: string, seconds = WORKFLOW_TTL_SECONDS) => DBOS.recv<T>(eventName, seconds)

export async function awaitMultiPartyChoice<T>(
    cmd: IncomingCommand,
    eventName: string,
    content: { content: string; photoUrl?: string; editMessageId?: string; rows?: number[] },
    options: Array<{ title: string; data: T; color?: ButtonColor }>,
    authorIds: string[],
    isValid: (choice: { data: T; clickerUserId: string }) => boolean,
    timeoutSeconds: number = WORKFLOW_TTL_SECONDS,

    onProgress?: (choice: { data: T; clickerUserId: string }, buttons: ButtonSpec[][]) => void | Promise<void>,
): Promise<{ data: T; clickerUserId: string; messageId?: string } | null> {
    const buttons = buildInteractiveButtons(cmd.workflowIDToBeAssigned, eventName, options, content.rows)

    await reply(cmd, {
        content: content.content,
        photoUrl: content.photoUrl,
        editMessageId: content.editMessageId,
        rows: content.rows,
        eventName,
        restricted: 'author',
        authorIds,
        multiUse: true,
        options: options.map(o => ({ title: o.title, data: o.data, color: o.color })),
    })

    const deadline = Date.now() + timeoutSeconds * 1000
    while (true) {
        const remainingSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
        const received = await DBOS.recv<{ value: T, messageId?: string, clickerUserId?: string }>(eventName, remainingSeconds)
        if (!received) return null

        const clickerUserId = received.clickerUserId ?? authorIds[0]!
        const choice = { data: received.value, clickerUserId }
        if (!isValid(choice)) {
            await onProgress?.(choice, buttons)
            continue
        }

        await rawClient.hDel(`workflow:${cmd.workflowIDToBeAssigned}`, eventName)
        return { ...choice, messageId: received.messageId }
    }
}
