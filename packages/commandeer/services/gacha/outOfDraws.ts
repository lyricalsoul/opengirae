import { addHours, formatDistanceToNow, startOfHour } from 'date-fns'
import { enUS, ptBR } from 'date-fns/locale'
import { fill } from '@girae/i18n'
import type { Replies } from '@girae/common/replies'

export function outOfDrawsMessage({ locale, t }: Replies): string {
  const nextRegen = startOfHour(addHours(new Date(), 1));
  const when = formatDistanceToNow(nextRegen, { locale: { pt: ptBR, en: enUS }[locale], addSuffix: true });
  return fill(t.girar.outOfDraws, { when });
}
