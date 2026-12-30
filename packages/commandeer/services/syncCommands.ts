import { createRestManager } from '@discordeno/rest'
import { withTimeouts } from '@girae/common/discordRest'
import { listCommands } from '../loaders/commands'
import { buildApplicationCommands, buildGlobalCommands } from './discordCommands'

// both replace the whole list, so running them again is harmless. they return how many commands were sent

export async function syncTelegramCommands(): Promise<number> {
  const commands = listCommands()
    .filter(c => c.guards.length === 0)
    .map(c => ({ command: c.module.info.name, description: c.module.info.description }))
    .sort((a, b) => a.command.localeCompare(b.command))

  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/setMyCommands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ commands }),
    signal: AbortSignal.timeout(20_000),
  })
  const json = await res.json() as { ok: boolean; description?: string }
  if (!json.ok) throw new Error(json.description)
  return commands.length
}

export async function syncDiscordCommands(): Promise<number> {
  const token = process.env.DISCORD_TOKEN
  if (!token) throw new Error('DISCORD_TOKEN is not set')

  const rest = withTimeouts(createRestManager({ token }))
  const devGuildId = process.env.DISCORD_DEV_GUILD_ID
  const commands = devGuildId ? buildApplicationCommands() : buildGlobalCommands()
  if (devGuildId) await rest.upsertGuildApplicationCommands(devGuildId, commands)
  else await rest.upsertGlobalApplicationCommands(commands)
  return commands.length
}
