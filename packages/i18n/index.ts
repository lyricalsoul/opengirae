export const LOCALES = ['pt', 'en'] as const
export type Locale = (typeof LOCALES)[number]

type Params<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Params<Rest> : never
type Args<S extends string> = [Params<S>] extends [never] ? [] : [values: Record<Params<S>, string | number>]

// the type of `text` says which values it needs, so forgetting one fails tsc
export const fill = <S extends string>(text: S, ...[values]: Args<S>): string =>
  text.replace(/\{(\w+)\}/g, (_, name) => {
    const value = (values as Record<string, string | number> | undefined)?.[name]
    if (value === undefined) throw new Error(`no value for {${name}} in "${text}"`)
    return String(value)
  })

// pt alone says "0 card", pt-PT says "0 cards"
export const plural = <T>(locale: Locale, forms: { one: T; other: T }, count: number): T =>
  new Intl.PluralRules(locale === 'pt' ? 'pt-PT' : locale).select(count) === 'one' ? forms.one : forms.other

// takes what telegram, discord and browsers report. unknown stays in portuguese, any other language reads english
export const toLocale = (tag?: string | null): Locale => !tag || /^pt([-_]|$)/i.test(tag) ? 'pt' : 'en'
