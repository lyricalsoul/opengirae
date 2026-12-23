import { plural, type Locale } from '@girae/i18n'
import * as en from '@girae/i18n/en/replies/index'
import * as pt from '@girae/i18n/pt/replies/index'
import { UsersDB } from '@girae/database/users'
import type { Platform } from './commands/types'

const TEXTS = { pt, en }
const NUMBERS = { pt: 'pt-BR', en: 'en-US' }

// the reply texts of packages/i18n/texts/replies in one language. in a command: repliesIn(ctx.locale)
export const repliesIn = (locale: Locale = 'pt') => ({
  locale,
  t: TEXTS[locale],
  num: (value: number) => value.toLocaleString(NUMBERS[locale]),
  pick: <T>(forms: { one: T; other: T }, count: number) => plural(locale, forms, count),
})

export type Replies = ReturnType<typeof repliesIn>

// for whoever isn't the author of a ctx: a DM to someone else, or a button's clicker
export const repliesFor = async (platform: Platform, platformId: string) => repliesIn(await UsersDB.getLocale(platform, platformId))
