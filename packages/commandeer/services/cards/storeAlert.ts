import { StorefrontDB } from '@girae/database/storefront'
import type { ButtonSpec } from '@girae/common/dbos/messaging'
import type { Replies } from '@girae/common/replies'
import { appLink } from '../botInfo'
import { cardItems, discotecaItems } from '../items'
import { dmUser } from '../users/dm'

export const storeAlertButton = ({ t }: Replies, turn: 'on' | 'off'): ButtonSpec =>
  ({ text: t.wish.alert[turn === 'on' ? 'turnOn' : 'turnOff'], quickView: { handler: 'store-alert', arg: turn } })

export async function sendWishesOnSale(sound: boolean): Promise<void> {
  for (const { userId, cardIds, entryIds } of await StorefrontDB.getWishers()) {
    const items = [...await cardItems.byIds(cardIds), ...await discotecaItems.byIds(entryIds)]
    const picture = cardIds.length ? { cardId: cardIds[0]! } : { entryId: entryIds[0]! }
    await dmUser(userId, { kind: 'wishesOnSale', count: items.length, ...picture }, async (say, platform) => ({
      content: `${say.t.wish.alert.onSale}\n\n${items.map(i => i.label).join('\n')}\n\n${say.t.wish.alert.untilNext}`,
      buttonRows: [[{ text: say.t.wish.alert.openStore, url: await appLink(platform, 'loja') }], [storeAlertButton(say, 'off')]],
      sound,
    }))
  }
}
