import { StorefrontDB } from '@girae/database/storefront'
import type { ButtonSpec } from '@girae/common/dbos/messaging'
import type { Replies } from '@girae/common/replies'
import { getBotUsername } from '../botInfo'
import { cardItems, discotecaItems } from '../items'
import { dmUser } from '../users/dm'

export const storeAlertButton = ({ t }: Replies, turn: 'on' | 'off'): ButtonSpec =>
  ({ text: t.wish.alert[turn === 'on' ? 'turnOn' : 'turnOff'], quickView: { handler: 'store-alert', arg: turn } })

export async function sendWishesOnSale(sound: boolean): Promise<void> {
  for (const { userId, cardIds, entryIds } of await StorefrontDB.getWishers()) {
    const items = [...await cardItems.byIds(cardIds), ...await discotecaItems.byIds(entryIds)]
    const url = `https://t.me/${await getBotUsername()}/store`
    await dmUser(userId, say => ({
      content: `${say.t.wish.alert.onSale}\n\n${items.map(i => i.label).join('\n')}\n\n${say.t.wish.alert.untilNext}`,
      buttonRows: [[{ text: say.t.wish.alert.openStore, url }], [storeAlertButton(say, 'off')]],
      sound,
    }))
  }
}
