import { fill, plural, type Locale } from '@girae/i18n'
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
  // the "page 2 of 5" line with what goes around it, or nothing when there is one page
  pageOf: (page: number, total: number, before = '', after = '') =>
    total > 1 ? `${before}📃 ${fill(TEXTS[locale].common.page, { page: page + 1, total })}${after}` : '',
  num: (value: number) => value.toLocaleString(NUMBERS[locale]),
  date: (value: Date) => value.toLocaleDateString(NUMBERS[locale], { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }),
  day: (value: Date) => value.toLocaleDateString(NUMBERS[locale], { timeZone: 'America/Sao_Paulo', day: '2-digit', month: locale === 'pt' ? '2-digit' : 'short' }),
  time: (value: Date) => value.toLocaleTimeString(NUMBERS[locale], { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
  pick: <T>(forms: { one: T; other: T }, count: number) => plural(locale, forms, count),
})

export type Replies = ReturnType<typeof repliesIn>

// for whoever isn't the author of a ctx: a DM to someone else, or a button's clicker
export const repliesFor = async (platform: Platform, platformId: string) => repliesIn(await UsersDB.getLocale(platform, platformId))
