import { info, error } from '@girae/common/logger'
import { startHealthServer } from '@girae/common/health'
import { buildApplicationCommands, buildGlobalCommands } from '@girae/commandeer/services/discordCommands'
import { bot, connected } from './bot'
import { handleInteraction } from './interactions'
import { surviveFailures } from './survive'

surviveFailures()
startHealthServer(parseInt(process.env.PORT ?? '8080', 10), connected)

bot.events.ready = async ({ shardId, user }) => {
  info('discord-inbounder', `Shard ${shardId} ready, user id: ${user.id}`)

  try {
    const devGuildId = process.env.DISCORD_DEV_GUILD_ID
    const commands = devGuildId ? buildApplicationCommands() : buildGlobalCommands()
    if (devGuildId) {
      await bot.helpers.upsertGuildApplicationCommands(BigInt(devGuildId), commands)
      info('discord-inbounder', `Registered ${commands.length} application commands on guild ${devGuildId}`)
    } else {
      await bot.helpers.upsertGlobalApplicationCommands(commands)
      info('discord-inbounder', `Registered ${commands.length} application commands globally`)
    }
  } catch (e) {
    error('discord-inbounder', `Failed to register application commands: ${e} ${Bun.inspect((e as Error).cause)}`)
  }
}

bot.events.interactionCreate = interaction => handleInteraction(bot, interaction)

await bot.start()
