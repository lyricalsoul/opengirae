import { createBot, GatewayIntents, ActivityTypes } from 'discordeno'
import { withTimeouts } from '@girae/common/discordRest'
import { isConnected, watchConnection } from './survive'

export const bot = createBot({
  token: process.env.DISCORD_TOKEN!,
  intents: GatewayIntents.Guilds,
  gateway: {
    events: { disconnected: () => watchdog.disconnected() },
    makePresence: async () => ({
      since: null,
      status: 'online',
      activities: [{ name: 'underscores', type: ActivityTypes.Listening }],
    }),
  },
  desiredProperties: {
    user: {
      id: true,
      username: true,
      globalName: true,
      avatar: true,
      accentColor: true,
      discriminator: true,
    },
    member: {
      user: true,
    },
    message: {
      id: true,
    },
    channel: {
      id: true,
      name: true,
    },
    attachment: {
      url: true,
      contentType: true,
      size: true,
    },
    interaction: {
      id: true,
      type: true,
      token: true,
      channelId: true,
      guildId: true,
      locale: true,
      data: true,
      member: true,
      user: true,
      message: true,
    },
    interactionCallbackResponse: {
      interaction: true,
    },
    interactionCallback: {
      responseMessageId: true,
    },
  },
})

withTimeouts(bot.rest)

export const connected = () => isConnected(bot.gateway.shards)
const watchdog = watchConnection(connected)
