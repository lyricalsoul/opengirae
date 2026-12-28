import { PrestigeDB, upgradeLevels } from '@girae/database/prestige'
import { shownEffect, UPGRADE_IDS, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { VanitiesDB } from '@girae/database/vanities'
import type { PageView } from '@girae/common/dbos/messaging'
import type { Replies } from '@girae/common/replies'
import { fill } from '@girae/i18n'
import { escapeMarkdown } from '@girae/common/utilities/markdown'

export const PRESTIGE_PAGE = 'prestigio'

type User = NonNullable<Awaited<ReturnType<typeof UsersDB.getUserById>>>
type View = Pick<PageView, 'content' | 'extraRows'>
const button = (text: string, arg: string) => ({ text, arg, page: 0 })

const values = (user: User, id: UpgradeId, level: number) => {
  const player = { maxDraws: user.maxDraws, levels: upgradeLevels(user) }
  return { now: shownEffect(id, level - 1, player), next: shownEffect(id, level, player) }
}

export async function shopView({ t }: Replies, user: User): Promise<View> {
  const { shop, upgrades } = t.prestige
  const [designs, owned] = await Promise.all([PrestigeDB.listDesigns(), VanitiesDB.getBoughtItemIds(user.id)])
  const lines = UPGRADE_IDS.map(id => {
    const { emoji, name, line } = upgrades[id]
    const level = upgradeLevels(user)[id]
    const price = upgradePrice(id, level)
    return price === undefined ? `${emoji} **${name}**\n${shop.last}`
      : `${emoji} **${name}**: ${fill(line, values(user, id, level + 1))}\n${fill(shop.price, { price })}`
  })
  lines.push(...designs.map(d => `🎁 **${escapeMarkdown(d.title)}**: ${escapeMarkdown(d.description)}\n${owned.includes(d.id) ? shop.owned : fill(shop.price, { price: d.prestigePrice! })}`))
  const buttons = [
    ...UPGRADE_IDS.filter(id => upgradePrice(id, upgradeLevels(user)[id]) !== undefined).map(id => button(`${upgrades[id].emoji} ${upgrades[id].button}`, `o-${id}`)),
    ...designs.filter(d => !owned.includes(d.id)).map(d => button(`🎁 ${d.title}`, `o-d${d.id}`)),
  ]
  return {
    content: [shop.title, user.prestige ? fill(shop.balance, { prestige: user.prestige }) : shop.none, ...lines].join('\n\n'),
    extraRows: user.prestige ? Array.from({ length: Math.ceil(buttons.length / 2) }, (_, i) => buttons.slice(i * 2, i * 2 + 2)) : undefined,
  }
}

const withBalance = ({ t }: Replies, content: string, prestige: number): View =>
  ({ content: `${content}\n${prestige ? fill(t.prestige.shop.balance, { prestige }) : t.prestige.shop.none}` })

// o-<what> asks, b-<what>-<level> buys the level after that one, x goes back. d<id> is a design, bought with b-d<id>-<price>
export async function shopAction(say: Replies, user: User, arg: string): Promise<View> {
  const { t } = say
  const { shop, upgrades, designs } = t.prestige
  if (!await SettingsDB.isPrestigeEnabled()) return { content: t.prestige.closed }
  const [action, what, seen] = arg.split('-')
  const poor = (price: number, prestige = user.prestige): View => ({ content: fill(shop.poor, { price, prestige }) })
  const question = (title: string, body: string, price: number, buy: string): View => user.prestige < price ? poor(price) : {
    content: `${title}\n\n${body}\n${fill(shop.cost, { price, left: user.prestige - price })}`,
    extraRows: [[button(shop.buy, buy), button(t.common.cancel, 'x')]],
  }

  const design = what?.startsWith('d') ? (await PrestigeDB.listDesigns()).find(d => `d${d.id}` === what) : undefined
  if (design) {
    const title = escapeMarkdown(design.title)
    const price = design.prestigePrice!
    const owned = { content: fill(designs.owned, { title }) }
    if (action === 'b') {
      const bought = await PrestigeDB.buyDesign(user.id, design.id, Number(seen))
      if (bought.ok) return withBalance(say, `🎁 ${fill(designs.bought, { title })}\n${t.profile.design.howToGoBack}`, bought.prestige)
      return bought.reason === 'poor' ? poor(price) : bought.reason === 'owned' ? owned : shopView(say, user)
    }
    if (await VanitiesDB.hasBought(user.id, design.id)) return owned
    return question(`🎁 **${title}**`, `${escapeMarkdown(design.description)} ${designs.ask}`, price, `b-d${design.id}-${price}`)
  }

  const id = UPGRADE_IDS.find(u => u === what)
  if (!id) return shopView(say, user)
  const { emoji, name, ask, bought: boughtText } = upgrades[id]
  const level = action === 'b' ? Number(seen) : upgradeLevels(user)[id]
  const price = upgradePrice(id, level)
  if (!Number.isInteger(level) || level < 0 || price === undefined) return { content: fill(shop.atLast, { name }) }
  if (action !== 'b') return question(`${emoji} ${fill(shop.level, { name, level: level + 1 })}`, fill(ask, values(user, id, level + 1)), price, `b-${id}-${level}`)

  const bought = await PrestigeDB.buy(user.id, id, level)
  if (!bought.ok) return bought.reason === 'poor' ? poor(price) : bought.reason === 'last' ? { content: fill(shop.atLast, { name }) } : shopView(say, (await UsersDB.getUserById(user.id))!)
  const text = id === 'boost' && !user.boostedSubcategoryId ? t.prestige.collection.howTo : fill(boughtText, values(user, id, level + 1))
  return withBalance(say, `${emoji} ${text}`, bought.prestige)
}
