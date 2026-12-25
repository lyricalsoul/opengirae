import { Command, CommandArgument, CommandArgumentType, Page, Subcommand } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { PrestigeDB } from '@girae/database/prestige'
import { upgradeEffect } from '@girae/database/prestigeRules'
import type { subcategories } from '@girae/database/schemas/cards'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { fill } from '@girae/i18n'
import { commandText, subText } from '../../services/commandText'
import { PRESTIGE_PAGE, shopAction, shopView } from '../../services/prestige/shop'

export default class PrestigioCommand extends Command {
  static override info = {
    name: 'prestigio',
    ...commandText('prestigio'),
    aliases: ['prestígio', 'prestige'],
    discordEntrypointName: 'ver',
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    if (!await SettingsDB.isPrestigeEnabled()) {
      await reply(ctx, say.t.prestige.closed)
      return
    }
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (user) await replyPage(ctx, PRESTIGE_PAGE, '', { ...await shopView(say, user), hasNext: false })
  }

  @CommandArgument([{ name: 'colecao', type: CommandArgumentType.SUBCATEGORY }])
  @Subcommand({ name: 'colecao', aliases: ['coleção', 'collection', 'clc'], description: subText('prestigio', 'colecao') })
  static async collection(ctx: IncomingCommand, { colecao }: { colecao: typeof subcategories.$inferSelect }) {
    const { t } = repliesIn(ctx.locale)
    if (!await SettingsDB.isPrestigeEnabled()) {
      await reply(ctx, t.prestige.closed)
      return
    }
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return
    const name = escapeMarkdown(colecao.name)
    const result = await PrestigeDB.setBoost(user.id, colecao.id)
    await reply(ctx, result === 'locked' ? t.prestige.collection.locked
      : result === 'not_drawable' ? fill(t.prestige.collection.notDrawn, { name })
      : fill(t.prestige.collection.picked, { name, times: upgradeEffect('boost', user.boostLevel) }))
  }

  // restricted, so authorId is whoever clicked
  @Page({ name: PRESTIGE_PAGE, restricted: true })
  static async action(arg: string, _page: number, authorId: string, platform: Platform) {
    const say = await repliesFor(platform, authorId)
    const user = await UsersDB.getUserByPlatformAccount(platform, authorId)
    return user && { ...await shopAction(say, user, arg), hasNext: false }
  }
}
