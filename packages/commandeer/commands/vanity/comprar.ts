import { Command, QuickView, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { VanitiesDB } from '@girae/database/vanities'
import { UsersDB } from '@girae/database/users'
import { AuditDB } from '@girae/database/audit'
import { EconomyDB } from '@girae/database/economy'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { reply } from '@girae/common/dbos/messaging'
import { previewItem } from '@girae/common/ditto'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { confirmByAuthor } from '../../services/prompts'
import { toId } from '../../services/commandArguments'
import { commandText } from '../../services/commandText'

export default class ComprarCommand extends Command {
  static override info = {
    name: 'comprar',
    ...commandText('comprar'),
    useWorkflow: true
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'itemId', type: CommandArgumentType.NUMBER }])
  static override async execute(ctx: IncomingCommand, args: { itemId: number }) {
    const { t, num } = repliesIn(ctx.locale)
    const texts = t.store
    const item = await VanitiesDB.getStoreItemById(args.itemId)
    if (!item || !item.isAvailable || item.prestigePrice !== null) {
      await reply(ctx, texts.notFound)
      return
    }
    const title = escapeMarkdown(item.title)

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    if (await VanitiesDB.hasBought(user.id, item.id)) {
      await reply(ctx, fill(texts.alreadyOwned, { title }))
      return
    }
    const price = await EconomyDB.applyInflation(item.price)
    if (user.coins < price) {
      await reply(ctx, texts.notEnoughCoins)
      return
    }

    const preview = await previewItem(ctx.message.platform, ctx.message.author.id, item.id)
    const confirmed = await confirmByAuthor(ctx, 'comprar:confirm', {
      content: `**${title}** — ${escapeMarkdown(item.description)}\n💸 ${fill(texts.price, { price: num(price) })}\n\n${texts[item.type].askBuy}`,
      photoUrl: preview?.url ?? item.itemURL,
    })
    if (!confirmed) return

    const result = await VanitiesDB.buyItem(user.id, item.id)
    if (!result.ok) {
      await reply(ctx, result.reason === 'insufficient_funds' ? texts.notEnoughCoins : fill(texts.alreadyOwned, { title }))
      return
    }

    await AuditDB.log(user.id, 'vanity.purchase', { itemId: item.id, title: item.title, price: result.chargedPrice, type: item.type })
    await reply(ctx, {
      content: fill(texts.bought, { title, price: num(result.chargedPrice) }) + (item.type === 'profile' ? `\n\n${t.profile.design.howToGoBack}` : ''),
      photoUrl: item.itemURL,
      buttons: [{ text: texts.equipNow, quickView: { handler: 'equip', arg: `${item.type}:${item.id}` }, color: 'success' }],
    })
  }

  @QuickView({ name: 'equip' })
  static async equip(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const { t } = await repliesFor(platform, clickerUserId)
    const [type, itemIdStr] = arg.split(':')
    const itemId = toId(itemIdStr ?? '')
    const user = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if ((type !== 'background' && type !== 'sticker' && type !== 'profile') || isNaN(itemId) || !user) return t.store.equipFailed

    // /profile design's button for the default one
    if (type === 'profile' && itemId === 0) {
      await VanitiesDB.unequipDesign(user.id)
      return t.profile.design.backToStandard
    }

    const result = await VanitiesDB.equipItem(user.id, type, itemId)
    if (!result.ok) return result.reason === 'not_owned' ? t.store.notOwned : t.store.notFound
    return fill(t.store.equipped, { title: result.title })
  }
}
