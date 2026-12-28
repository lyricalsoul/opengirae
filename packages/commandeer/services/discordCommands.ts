import { listCommands, findCommand } from '../loaders/commands'
import { CommandArgumentType, type CommandArgumentSpec } from '@girae/common/commands'
import { ApplicationCommandOptionTypes, ApplicationCommandTypes, DiscordApplicationIntegrationType, DiscordInteractionContextType, DiscordInteractionEntryPointCommandHandlerType } from '@discordeno/types'
import type { CreateApplicationCommand } from '@discordeno/types'
import { CardsDB } from '@girae/database/cards'
import { VanitiesDB } from '@girae/database/vanities'
import { repliesIn } from '@girae/common/replies'
import type { Locale } from '@girae/i18n'
import { descriptionsOf } from './commandText'
import { activityEnabled } from './discordActivity'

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

// commands that read what was typed by themselves, with no @CommandArgument to take the fields from
const TYPED_FIELDS: Record<string, { name: string; required?: boolean }[]> = {
  wish: [{ name: 'card' }],
  wishdisco: [{ name: 'entry' }],
  quero: [{ name: 'subcategory' }],
  favgenero: [{ name: 'genre' }],
  add: [{ name: 'cards_raw', required: true }],
  remove: [{ name: 'cards_raw', required: true }],
  adddisco: [{ name: 'entries_raw', required: true }],
  removedisco: [{ name: 'entries_raw', required: true }],
  girarauto: [{ name: 'quantidade', required: true }, { name: 'categoria' }],
  link: [{ name: 'codigo' }],
}

// on telegram these are used as a reply, to a person's message or to a file. discord has no such thing for a slash command
const PERSON = 'pessoa'
const FILE = 'arquivo'
const TAKE_PERSON = new Set(['cards', 'wish', 'wishdisco', 'pasta', 'troco', 'naotroco'])
const TAKE_FILE = new Set(['upload', 'uploaddisco'])

const toOptionName = (name: string) => name.replace(/([A-Z])/g, '_$1').toLowerCase()

function fieldsOf(commandName: string, methodName: string, specs: CommandArgumentSpec[] = []): DiscordOption[] | undefined {
  const isMain = methodName === 'execute'
  // a choice instead of a subcommand, so /girar works on its own. its value reaches the command as the '*' argument
  if (commandName === 'girar') {
    return [{
      name: 'quantidade',
      ...describe(descriptionsOf('girar', '*')),
      type: ApplicationCommandOptionTypes.String,
      required: false,
      choices: [{ name: optionTexts.en.all, nameLocalizations: { 'pt-BR': optionTexts.pt.all }, value: '*' }],
    }]
  }

  const field = (name: string, type = ApplicationCommandOptionTypes.String, required = false): DiscordOption =>
    ({ name, ...describeOption(commandName, name), type, required })
  const fields = [
    ...(isMain && TYPED_FIELDS[commandName] || []).map(f => field(f.name, undefined, f.required)),
    ...specs.map(spec => ({
      ...field(toOptionName(spec.name), OPTION_TYPE_MAP[spec.type], !spec.nullable || TAKE_FILE.has(commandName)),
      autocomplete: AUTOCOMPLETE_TYPES.has(spec.type) || undefined,
    })),
    ...(isMain && TAKE_PERSON.has(commandName) ? [field(PERSON, ApplicationCommandOptionTypes.User)] : []),
    ...(isMain && TAKE_FILE.has(commandName) ? [field(FILE, ApplicationCommandOptionTypes.Attachment, true)] : []),
  ]
  return fields.length ? fields : undefined
}

function optionsFor(commandName: string, module: any): DiscordOption[] | undefined {
  const fields = (methodName: string) => fieldsOf(commandName, methodName, module.commandArguments?.[methodName])
  const subcommands: Record<string, { name: string; methodName: string }> | undefined = module.subcommands
  if (!subcommands || commandName === 'girar') return fields('execute')

  const subcommand = (name: string, methodName: string, texts: Record<Locale, string>): DiscordOption =>
    ({ name, ...describe(texts), type: ApplicationCommandOptionTypes.SubCommand, options: fields(methodName) })
  const entrypoint = module.info.discordEntrypointName
  return [
    ...(entrypoint ? [subcommand(entrypoint, 'execute', descriptionsOf(commandName))] : []),
    ...[...new Set(Object.values(subcommands))].map(s => subcommand(s.name, s.methodName, descriptionsOf(commandName, s.name))),
  ]
}

type SentOption = { name: string; type: number; value?: unknown; focused?: boolean; options?: SentOption[] }

export function unwrapSubcommand(options: SentOption[] = []): { subcommandName?: string; options: SentOption[] } {
  const [first] = options
  return first?.type === ApplicationCommandOptionTypes.SubCommand ? { subcommandName: first.name, options: first.options ?? [] } : { options }
}

// what someone filled in, as the arguments they would have typed. discord doesn't promise an order, so ours comes from the command
export function readOptions(commandName: string, sent?: SentOption[]): { args: string[]; personId?: string; attachmentId?: string } {
  const { subcommandName, options } = unwrapSubcommand(sent)
  const module = findCommand(commandName)?.module as any
  const known = module && optionsFor(commandName, module)
  const fields = (subcommandName ? known?.find((o: DiscordOption) => o.name === subcommandName)?.options : known) ?? []
  const position = (name: string) => fields.findIndex((f: DiscordOption) => f.name === name)
  const valueOf = (name: string) => { const option = options.find(o => o.name === name); return option && String(option.value) }
  return {
    args: [
      ...(subcommandName && subcommandName !== module?.info.discordEntrypointName ? [subcommandName] : []),
      ...options.filter(o => o.name !== PERSON && o.name !== FILE).sort((a, b) => position(a.name) - position(b.name)).map(o => String(o.value ?? '')),
    ],
    personId: valueOf(PERSON),
    attachmentId: valueOf(FILE),
  }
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

// every overwrite of the global list has to bring this one, which discord makes when activities are turned on. a server's list has none
export const ENTRY_POINT = {
  name: 'launch',
  description: 'Open Giraê',
  descriptionLocalizations: { 'pt-BR': 'Abrir a Giraê' },
  type: ApplicationCommandTypes.PrimaryEntryPoint,
  handler: DiscordInteractionEntryPointCommandHandlerType.DiscordLaunchActivity,
  integrationTypes: [DiscordApplicationIntegrationType.GuildInstall, DiscordApplicationIntegrationType.UserInstall],
  contexts: [DiscordInteractionContextType.Guild, DiscordInteractionContextType.BotDm, DiscordInteractionContextType.PrivateChannel],
}

export function buildGlobalCommands(): CreateApplicationCommand[] {
  const commands = buildApplicationCommands()
  return activityEnabled() ? [...commands, ENTRY_POINT] : commands
}
