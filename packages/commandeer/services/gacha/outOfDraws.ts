import { addHours, formatDistanceToNow, startOfHour } from 'date-fns'
import { ptBR } from 'date-fns/locale'

export function outOfDrawsMessage(): string {
  const nextRegen = startOfHour(addHours(new Date(), 1));
  const timeUntil = formatDistanceToNow(nextRegen, { locale: ptBR, addSuffix: true });
  return `Ah... sinto muito, mas você já girou os cards que podia por agora. 😣\nVocê receberá mais giros **${timeUntil}**.`;
}
