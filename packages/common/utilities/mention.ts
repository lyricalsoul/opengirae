import type { Platform } from '../commands/types'
import { escapeMarkdown } from './markdown'

// `on` is where the message goes, when that isn't where the person is: they can't be mentioned there, only named
export function mention(platform: Platform, userId: string, name: string, on = platform): string {
  if (on !== platform) return `**${escapeMarkdown(name)}**`
  if (platform === 'discord') return `<@${userId}>`
  return `[${escapeMarkdown(name)}](tg://user?id=${userId})`
}
