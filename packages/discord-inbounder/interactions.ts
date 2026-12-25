import type { Message, MessageAuthor, MessageChat, IncomingCommand } from '@girae/common/commands/types'
import { avatarUrl, InteractionTypes, InteractionResponseTypes, MessageFlags, type InteractionResponse } from 'discordeno'
import { parseCommandButton, processCallback } from '@girae/common/inbound/callback'
import { commandQueue } from '@girae/common/queue'
import { repliesIn } from '@girae/common/replies'
import { findArgumentSpec, readOptions, searchChoicesFor, unwrapSubcommand } from '@girae/commandeer/services/discordCommands'
import { findCommand } from '@girae/commandeer/loaders/commands'
import { UsersDB } from '@girae/database/users'
import { toLocale } from '@girae/i18n'
import type { bot as Bot } from './bot'

type Discord = typeof Bot
type Interaction = Parameters<NonNullable<Discord['events']['interactionCreate']>>[0]

const ATTEMPTS = 3
const ALREADY_ANSWERED = /"code":\s*40060\b/

// discord gives up after 3 seconds, so a failure on their side is retried right away. gives the id of the reply, or nothing when
// another process or an earlier delivery already took this one
async function acknowledge(discord: Discord, { id, token }: Interaction, response: InteractionResponse): Promise<string | undefined> {
  for (let attempt = 1; ; attempt++) {
    try {
      const sent = await discord.helpers.sendInteractionResponse(id, token, response, { withResponse: true })
      return String(sent!.interaction.responseMessageId)
    } catch (e) {
      const { status = 0, body = '' } = ((e as Error).cause ?? {}) as { status?: number; body?: string }
      if (ALREADY_ANSWERED.test(body)) {
        // our own earlier attempt arrived in spite of its error
        return attempt > 1 ? String((await discord.helpers.getOriginalInteractionResponse(token)).id) : undefined
      }
      if (status < 500 || attempt === ATTEMPTS) throw e
      await Bun.sleep(200 * attempt)
    }
  }
}

async function runCommand(discord: Discord, interaction: Interaction, name: string, args: string[], message: Omit<Message, 'id' | 'content' | 'timestamp' | 'platform'>) {
  const { t } = repliesIn(toLocale(interaction.locale))
  const command = findCommand(name)?.module
  if (!command) {
    await acknowledge(discord, interaction, {
      type: InteractionResponseTypes.ChannelMessageWithSource,
      data: { content: t.common.actionExpired, flags: MessageFlags.Ephemeral },
    })
    return
  }

  const replyId = await acknowledge(discord, interaction, {
    type: InteractionResponseTypes.DeferredChannelMessageWithSource,
    data: command.info.ephemeral ? { flags: MessageFlags.Ephemeral } : undefined,
  })
  if (!replyId) return

  try {
    await commandQueue.add('executeCommand', {
      name,
      args,
      message: { ...message, id: replyId, content: `/${name}`, timestamp: new Date(), platform: 'discord', interactionToken: interaction.token },
      workflowIDToBeAssigned: Bun.randomUUIDv7(),
    } satisfies IncomingCommand)
  } catch (e) {
    await discord.helpers.editOriginalInteractionResponse(interaction.token, { content: t.common.error }).catch(() => undefined)
    throw e
  }
}

export async function handleInteraction(discord: Discord, interaction: Interaction): Promise<void> {
  const { data } = interaction

  if (interaction.type === InteractionTypes.ApplicationCommandAutocomplete) {
    if (!data?.name) return
    const { subcommandName, options } = unwrapSubcommand(data.options)
    const focused = options.find(o => o.focused)
    if (!focused) return

    const spec = findArgumentSpec(data.name, focused.name, subcommandName)
    const choices = spec ? await searchChoicesFor(spec, String(focused.value ?? '')) : []
    await discord.helpers.sendInteractionResponse(interaction.id, interaction.token, {
      type: InteractionResponseTypes.ApplicationCommandAutocompleteResult,
      data: { choices },
    })
    return
  }

  const user = interaction.member?.user ?? interaction.user
  if (!user || !interaction.channelId) return

  const author: MessageAuthor = {
    id: user.id.toString(),
    name: user.globalName ?? user.username,
    avatarUrl: avatarUrl(user.id, user.discriminator, { avatar: user.avatar }),
    language: interaction.locale,
  }
  const chat: MessageChat = { id: interaction.channelId.toString(), title: '', guildId: interaction.guildId?.toString() }

  UsersDB.touchUsername('discord', author.id, undefined, author.name, author.avatarUrl, interaction.locale).catch(() => undefined)

  if (interaction.type === InteractionTypes.ApplicationCommand && data?.name) {
    const { args, personId, attachmentId } = readOptions(data.name, data.options)
    const file = attachmentId ? data.resolved?.attachments?.get(BigInt(attachmentId)) : undefined
    const isVideo = file?.contentType?.startsWith('video/')
    await runCommand(discord, interaction, data.name, args, {
      author,
      chat,
      // a slash command can't reply to a message, so the person picked in it takes that place
      replyTo: personId ? { id: '', author: { id: personId, name: '', avatarUrl: '' }, chat, content: '', timestamp: new Date(), platform: 'discord' } : undefined,
      ...(file && (isVideo || file.contentType?.startsWith('image/'))
        ? { photoUrl: file.url, isVideo, isAnimatedPhoto: file.contentType === 'image/gif', fileSizeBytes: file.size }
        : {}),
    })
    return
  }

  if (interaction.type === InteractionTypes.MessageComponent && data?.customId && interaction.message?.id) {
    // like on telegram, the command answers in a message of its own and the one with the button stays
    const command = parseCommandButton(data.customId)
    if (command) {
      await runCommand(discord, interaction, command.name, command.args, { author, chat })
      return
    }
    await processCallback(data.customId, author.id, `${interaction.id}:${interaction.token}`, 'discord', chat.id, String(interaction.message.id), author.name)
  }
}
