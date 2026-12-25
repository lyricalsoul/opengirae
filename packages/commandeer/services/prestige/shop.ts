import { PrestigeDB, upgradeLevel } from '@girae/database/prestige'
import { EDGY_PRICE, UPGRADE_IDS, upgradeEffect, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules'
import { DRAWS_PER_HOUR } from '@girae/database/constants'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import type { PageView } from '@girae/common/dbos/messaging'
import type { Replies } from '@girae/common/replies'
import { fill } from '@girae/i18n'

export const PRESTIGE_PAGE = 'prestigio'
const EDGY = 'edgy'

type User = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>
type View = Pick<PageView, 'content' | 'extraRows'>
const button = (text: string, arg: string) => ({ text, arg, page: 0 })

// what the player reads: draws an hour, draws stored, how many percent, how many times
function shown(user: User, id: UpgradeId, level: number): number {
  const effect = upgradeEffect(id, level)
  if (id === 'drawRate') return DRAWS_PER_HOUR + effect
  if (id === 'drawLimit') return user.maxDraws - upgradeEffect(id, upgradeLevel(user, id)) + effect
  return id === 'boost' ? effect : Math.round((effect - 1) * 100)
}
const values = (user: User, id: UpgradeId, level: number) => ({ now: shown(user, id, level - 1), next: shown(user, id, level) })

export async function shopView({ t }: Replies, user: User): Promise<View> {
  const { shop, upgrades, edgy } = t.prestige
  const ownsEdgy = await PrestigeDB.ownsEdgy(user.id)
  const lines = UPGRADE_IDS.map(id => {
    const { emoji, name, line } = upgrades[id]
    const level = upgradeLevel(user, id)
    const price = upgradePrice(id, level)
    return price === undefined ? `${emoji} **${name}**\n${shop.last}`
      : `${emoji} **${name}**: ${fill(line, values(user, id, level + 1))}\n${fill(shop.price, { price })}`
  })
  lines.push(`🎁 **${edgy.name}**\n${ownsEdgy ? shop.owned : fill(shop.price, { price: EDGY_PRICE })}`)
  const buttons = [
    ...UPGRADE_IDS.filter(id => upgradePrice(id, upgradeLevel(user, id)) !== undefined).map(id => button(`${upgrades[id].emoji} ${upgrades[id].button}`, `o-${id}`)),
    ...(ownsEdgy ? [] : [button(`🎁 ${edgy.button}`, `o-${EDGY}`)]),
  ]
  return {
    content: [shop.title, user.prestige ? fill(shop.balance, { prestige: user.prestige }) : shop.none, ...lines].join('\n\n'),
    extraRows: user.prestige ? Array.from({ length: Math.ceil(buttons.length / 2) }, (_, i) => buttons.slice(i * 2, i * 2 + 2)) : undefined,
  }
}

const withBalance = ({ t }: Replies, content: string, prestige: number): View =>
  ({ content: `${content}\n${prestige ? fill(t.prestige.shop.balance, { prestige }) : t.prestige.shop.none}` })

// o-<what> asks, b-<what>-<level> buys the level after that one, x goes back
export async function shopAction(say: Replies, user: User, arg: string): Promise<View> {
  const { t } = say
  const { shop, upgrades, edgy } = t.prestige
  if (!await SettingsDB.isPrestigeEnabled()) return { content: t.prestige.closed }
  const [action, what, seen] = arg.split('-')
  const poor = (price: number, prestige = user.prestige): View => ({ content: fill(shop.poor, { price, prestige }) })
  const question = (title: string, body: string, price: number, buy: string): View => user.prestige < price ? poor(price) : {
    content: `${title}\n\n${body}\n${fill(shop.cost, { price, left: user.prestige - price })}`,
    extraRows: [[button(shop.buy, buy), button(t.common.cancel, 'x')]],
  }

  if (what === EDGY) {
    if (action === 'b') {
      const bought = await PrestigeDB.buyEdgy(user.id)
      if (bought.ok) return withBalance(say, `🎁 ${edgy.bought}`, bought.prestige)
      return bought.reason === 'owned' ? { content: edgy.owned } : poor(EDGY_PRICE)
    }
    if (await PrestigeDB.ownsEdgy(user.id)) return { content: edgy.owned }
    return question(`🎁 **${edgy.name}**`, edgy.ask, EDGY_PRICE, `b-${EDGY}`)
  }

  const id = UPGRADE_IDS.find(u => u === what)
  if (!id) return shopView(say, user)
  const { emoji, name, ask, bought: boughtText } = upgrades[id]
  const level = action === 'b' ? Number(seen) : upgradeLevel(user, id)
  const price = upgradePrice(id, level)
  if (!Number.isInteger(level) || level < 0 || price === undefined) return { content: fill(shop.atLast, { name }) }
  if (action !== 'b') return question(`${emoji} ${fill(shop.level, { name, level: level + 1 })}`, fill(ask, values(user, id, level + 1)), price, `b-${id}-${level}`)

  const bought = await PrestigeDB.buy(user.id, id, level)
  if (!bought.ok) return bought.reason === 'poor' ? poor(price) : bought.reason === 'last' ? { content: fill(shop.atLast, { name }) } : shopView(say, (await UsersDB.getUserById(user.id))!)
  const text = id === 'boost' && !user.boostedSubcategoryId ? t.prestige.collection.howTo : fill(boughtText, values(user, id, level + 1))
  return withBalance(say, `${emoji} ${text}`, bought.prestige)
}
