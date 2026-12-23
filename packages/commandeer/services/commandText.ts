import type { Command } from '@girae/common/commands'
import { fill, type Locale } from '@girae/i18n'
import * as en from '@girae/i18n/en/commands/index'
import * as pt from '@girae/i18n/pt/commands/index'
import { repliesIn } from '@girae/common/replies'
import { reply } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'

type HelpModule = typeof Command & { subcommands?: Record<string, { description?: string }> }
interface CommandText { description: string; usage?: string; subs: Record<string, string> }

const byName = (categories: typeof pt | typeof en): Record<string, CommandText> =>
  Object.assign({}, ...Object.values(categories).map(c => c.commands))
const texts = { pt: byName(pt), en: byName(en) }

function find(name: string): CommandText {
  const text = texts.pt[name]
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

export function categoryText(id: keyof typeof pt, locale: Locale) {
  const { title, description } = { pt, en }[locale][id]
  return { title, description }
}

// what /commands says about one, with a line per subcommand the usage doesn't mention
export function helpIn({ info, subcommands = {} }: HelpModule, locale: Locale = 'pt') {
  const text = texts[locale][info.name]
  // aliases share the entry of the subcommand they point to
  const subs = Object.entries(subcommands)
    .filter(([sub, entry], i, all) => !info.usage?.includes(sub) && all.findIndex(([, e]) => e === entry) === i)
    .map(([name, entry]) => ({ name, usage: `/${info.name} ${name}`, description: text?.subs[name] ?? entry.description ?? '' }))
  return { usage: usageIn(info, locale), description: text?.description ?? info.description, subs }
}

// staff commands only have the usage written in their code
export const usageIn = (info: { name: string; usage?: string }, locale: Locale = 'pt'): string =>
  texts[locale][info.name]?.usage ?? info.usage ?? `/${info.name}`

export const replyUsage = (ctx: IncomingCommand, info: { name: string; usage?: string }) =>
  reply(ctx, fill(repliesIn(ctx.locale).t.common.usage, { usage: usageIn(info, ctx.locale) }))

// runs for every command on boot, so a public one can't ship with its text only in the code
export function assertHasText({ info, subcommands }: typeof Command & { subcommands?: Record<string, { name: string }> }): void {
  if (info.guards?.length) return
  commandText(info.name)
  for (const { name } of Object.values(subcommands ?? {})) subText(info.name, name)
}
