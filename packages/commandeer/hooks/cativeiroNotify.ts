import { Hook } from '@girae/common/hooks'
import type { CardsNewEvent, DiscoNewEvent } from '@girae/common/hooks/types'
import { reply } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import { repliesFor } from '@girae/common/replies'
import { cardCativeiro, discoCativeiro, type CativeiroKind } from '../services/cards/cativeiro'
import { cardLabel } from '../services/labels'
import { buildCtx } from '../services/syntheticCtx'

export default class CativeiroNotifyHook {
  @Hook('cards:new')
  static async onCardsNew(event: CardsNewEvent) {
    if (event.reachedCativeiro === false) return
    await CativeiroNotifyHook.notify(cardCativeiro, event.cardId, event)
  }

  @Hook('disco:new')
  static async onDiscoNew(event: DiscoNewEvent) {
    await CativeiroNotifyHook.notify(discoCativeiro, event.entryId, event)
  }

  // best-effort private DM; fails silently if the user never opened a chat with the bot.
  private static async notify(kind: CativeiroKind, id: number, event: Omit<CardsNewEvent, 'cardId'>) {
    const item = await kind.find(id)
    if (!item || event.previousCount >= item.cativeiroThreshold || event.newCount < item.cativeiroThreshold) return

    const dm = buildCtx(event.platform, event.telegramId, event.displayName, event.telegramId)
    const { t } = await repliesFor(event.platform, event.telegramId)
    const text = item.type === 'album' ? t.cativeiro.disco.readyAlbum : t.cativeiro[kind.what].ready
    await reply(dm, fill(text, { count: item.cativeiroThreshold, item: cardLabel(item) }))
  }
}
