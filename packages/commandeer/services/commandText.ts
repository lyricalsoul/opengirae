import type { Command } from '@girae/common/commands'
import * as categories from '@girae/i18n/pt/commands/index'

interface CommandText { description: string; usage?: string; subs: Record<string, string> }

const texts: Record<string, CommandText> = Object.assign({}, ...Object.values(categories).map(c => c.commands))

function find(name: string): CommandText {
  const text = texts[name]
  if (!text) throw new Error(`/${name} has no text in packages/i18n/texts/commands`)
  return text
}

export function commandText(name: string): { description: string; usage: string } {
  const { description, usage = `/${name}` } = find(name)
  return { description, usage }
}

export function subText(name: string, sub: string): string {
  const text = find(name).subs[sub]
  if (!text) throw new Error(`/${name} ${sub} has no text in packages/i18n/texts/commands`)
  return text
}

// runs for every command on boot, so a public one can't ship with its text only in the code
export function assertHasText({ info, subcommands }: typeof Command & { subcommands?: Record<string, { name: string }> }): void {
  if (info.guards?.length) return
  commandText(info.name)
  for (const { name } of Object.values(subcommands ?? {})) subText(info.name, name)
}
