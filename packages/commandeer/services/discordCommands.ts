import { listCommands, findCommand } from '../loaders/commands'
import { CommandArgumentType, type CommandArgumentSpec } from '@girae/common/commands'
import { ApplicationCommandOptionTypes, DiscordApplicationIntegrationType, DiscordInteractionContextType } from '@discordeno/types'
import type { CreateApplicationCommand } from '@discordeno/types'
import { CardsDB } from '@girae/database/cards'
import { VanitiesDB } from '@girae/database/vanities'
import { repliesIn } from '@girae/common/replies'
import type { Locale } from '@girae/i18n'
import { descriptionsOf } from './commandText'

const OPTION_TYPE_MAP: Record<CommandArgumentType, ApplicationCommandOptionTypes> = {
  [CommandArgumentType.CARD]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.CATEGORY]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.SUBCATEGORY]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.DISCOTECA_GENRE]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.DISCOTECA_SUBCATEGORY]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.DISCOTECA_ENTRY]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.DISCOTECA_ARTIST]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.VANITY_ITEM]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.STRING]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.HEX_COLOR]: ApplicationCommandOptionTypes.String,
  [CommandArgumentType.NUMBER]: ApplicationCommandOptionTypes.Number,
  [CommandArgumentType.BOOLEAN]: ApplicationCommandOptionTypes.Boolean,
  [CommandArgumentType.USER_MENTION]: ApplicationCommandOptionTypes.User,
  [CommandArgumentType.EMOJI]: ApplicationCommandOptionTypes.String,
}

const AUTOCOMPLETE_TYPES = new Set([
  CommandArgumentType.CARD,
  CommandArgumentType.CATEGORY,
  CommandArgumentType.SUBCATEGORY,
  CommandArgumentType.VANITY_ITEM,
])

type Localized = { 'pt-BR': string }
type DiscordOption = {
  name: string; description: string; descriptionLocalizations: Localized; type: ApplicationCommandOptionTypes
  required?: boolean; autocomplete?: boolean; options?: DiscordOption[]; choices?: { name: string; nameLocalizations: Localized; value: string }[]
}

// english for everyone, portuguese for whoever uses discord in it
const describe = ({ pt, en }: Record<Locale, string>) => ({ description: en, descriptionLocalizations: { 'pt-BR': pt } })

const optionTexts = { pt: repliesIn('pt').t.options, en: repliesIn('en').t.options }

function describeOption(commandName: string, option: string) {
  const find = ({ any, of }: { any: object; of: object }): string =>
    (of as Record<string, Record<string, string>>)[commandName]?.[option] ?? (any as Record<string, string>)[option]!
  if (!find(optionTexts.pt)) throw new Error(`/${commandName}: ${option} has no text in packages/i18n/texts/replies/options.pkl`)
  return describe({ pt: find(optionTexts.pt), en: find(optionTexts.en) })
}

const OPTION_OVERRIDES: Record<string, () => DiscordOption[]> = {
  wish: () => [{ name: 'card', ...describeOption('wish', 'card'), type: ApplicationCommandOptionTypes.String, required: false }],
  // a choice instead of a subcommand, so /girar works on its own. its value reaches the command as the '*' argument
  girar: () => [{
    name: 'quantidade',
    ...describe(descriptionsOf('girar', '*')),
    type: ApplicationCommandOptionTypes.String,
    required: false,
    choices: [{ name: optionTexts.en.all, nameLocalizations: { 'pt-BR': optionTexts.pt.all }, value: '*' }],
  }],
}

const toOptionName = (name: string) => name.replace(/([A-Z])/g, '_$1').toLowerCase()

function mapSpecsToOptions(commandName: string, specs: CommandArgumentSpec[] | undefined): DiscordOption[] | undefined {
  if (!specs?.length) return undefined
  return specs.map(spec => ({
    name: toOptionName(spec.name),
    ...describeOption(commandName, toOptionName(spec.name)),
    type: OPTION_TYPE_MAP[spec.type],
    required: !spec.nullable,
    autocomplete: AUTOCOMPLETE_TYPES.has(spec.type) || undefined,
  }))
}

function optionsFor(commandName: string, module: any): DiscordOption[] | undefined {
  if (OPTION_OVERRIDES[commandName]) return OPTION_OVERRIDES[commandName]()

  const subcommands: Record<string, { name: string; methodName: string }> | undefined = module.subcommands
  if (!subcommands) return mapSpecsToOptions(commandName, module.commandArguments?.['execute'])

  const subcommand = (name: string, methodName: string, texts: Record<Locale, string>): DiscordOption => ({
    name,
    ...describe(texts),
    type: ApplicationCommandOptionTypes.SubCommand,
    options: mapSpecsToOptions(commandName, module.commandArguments?.[methodName]),
  })
  const entrypoint = module.info.discordEntrypointName
  return [
    ...(entrypoint ? [subcommand(entrypoint, 'execute', descriptionsOf(commandName))] : []),
    ...[...new Set(Object.values(subcommands))].map(s => subcommand(s.name, s.methodName, descriptionsOf(commandName, s.name))),
  ]
}

export function findArgumentSpec(commandName: string, discordOptionName: string, subcommandName?: string): CommandArgumentSpec | undefined {
  const cmd = findCommand(commandName)
  if (!cmd) return undefined
  const module = cmd.module as any
  const methodName = !subcommandName || subcommandName === module.info?.discordEntrypointName
    ? 'execute'
    : module.subcommands?.[subcommandName]?.methodName
  if (!methodName) return undefined
  const specs: CommandArgumentSpec[] | undefined = module.commandArguments?.[methodName]
  return specs?.find(spec => toOptionName(spec.name) === discordOptionName)
}

export async function searchChoicesFor(spec: CommandArgumentSpec, query: string): Promise<{ name: string; value: string }[]> {
  switch (spec.type) {
    case CommandArgumentType.CARD: {
      const results = await CardsDB.searchCardsByName(query, 25)
      return results.map(c => ({ name: c.name.slice(0, 100), value: String(c.id) }))
    }
    case CommandArgumentType.CATEGORY: {
      const results = await CardsDB.searchCategoriesByName(query, 25)
      return results.map(c => ({ name: c.name.slice(0, 100), value: String(c.id) }))
    }
    case CommandArgumentType.SUBCATEGORY: {
      const results = await CardsDB.searchSubcategoriesByName(query, 25)
      return results.map(s => ({ name: s.name.slice(0, 100), value: String(s.id) }))
    }
    case CommandArgumentType.VANITY_ITEM: {
      const results = await VanitiesDB.searchStoreItemsByType(spec.vanityType, query, 25)
      return results.map(i => ({ name: i.title.slice(0, 100), value: String(i.id) }))
    }
    default:
      return []
  }
}

export function buildApplicationCommands(): CreateApplicationCommand[] {
  const commands: CreateApplicationCommand[] = []

  for (const { module, guards } of listCommands()) {
    if (guards.length > 0) continue // staff-only commands stay out of the public slash-command list

    const info = module.info
    if (info.name === 'unimplemented') continue

    commands.push({
      name: info.name,
      ...describe(descriptionsOf(info.name)),
      options: optionsFor(info.name, module),
      integrationTypes: [DiscordApplicationIntegrationType.GuildInstall, DiscordApplicationIntegrationType.UserInstall],
      contexts: [DiscordInteractionContextType.Guild, DiscordInteractionContextType.BotDm, DiscordInteractionContextType.PrivateChannel],
    })
  }

  return commands
}
