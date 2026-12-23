import { fill, type Locale } from '@girae/i18n'
import { repliesIn } from '../replies'

// telegram rejects a message over 4096 chars, so a user-sized list has to be cut
export function capLines(lines: string[], limit = 20, locale?: Locale): string {
  if (lines.length <= limit) return lines.join('\n')
  return `${lines.slice(0, limit).join('\n')}\n${fill(repliesIn(locale).t.common.andMore, { count: lines.length - limit })}`
}
