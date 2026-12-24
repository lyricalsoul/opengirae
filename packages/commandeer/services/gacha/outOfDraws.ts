import { addHours, formatDistanceToNow, startOfHour } from 'date-fns'
import { enUS, ptBR } from 'date-fns/locale'
import { fill } from '@girae/i18n'
import type { Replies } from '@girae/common/replies'
import type { MessageReply } from '@girae/common/dbos/messaging'
import { alertButton } from './drawsAlert'

export function outOfDrawsMessage(say: Replies, user: { notifyDrawsFull: boolean }): MessageReply {
  const { locale, t } = say;
  const nextRegen = startOfHour(addHours(new Date(), 1));
  const when = formatDistanceToNow(nextRegen, { locale: { pt: ptBR, en: enUS }[locale], addSuffix: true });
  return {
    content: fill(t.girar.outOfDraws, { when }),
    buttons: user.notifyDrawsFull ? undefined : [alertButton(say, 'on')],
  };
}
