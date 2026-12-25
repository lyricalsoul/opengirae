import { Command, Page, Subcommand } from '@girae/common/commands'
import { reply, replyPage } from '@girae/common/dbos/messaging'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { PrestigeDB } from '@girae/database/prestige'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { commandText, subText } from '../../services/commandText'
import { answerAscension, ASCENSION_PAGE, previewText, question, refusalText, waitingView } from '../../services/prestige/ascension'
import { isPrivateLinkChat } from './link'

export default class AscenderCommand extends Command {
  static override info = {
    name: 'ascender',
    ...commandText('ascender'),
    aliases: ['ascensao', 'ascensão', 'ascend'],
    discordEntrypointName: 'ver',
    ephemeral: true,
  }

  static override async execute(ctx: IncomingCommand) {
    await AscenderCommand.show(ctx, false)
  }

  @Subcommand({ name: 'confirmar', aliases: ['confirm'], description: subText('ascender', 'confirmar') })
  static async confirm(ctx: IncomingCommand) {
    await AscenderCommand.show(ctx, true)
  }

  private static async show(ctx: IncomingCommand, asking: boolean) {
    const say = repliesIn(ctx.locale)
    const { platform, author } = ctx.message
    if (!await SettingsDB.isPrestigeEnabled() || !isPrivateLinkChat(ctx)) {
      await reply(ctx, await SettingsDB.isPrestigeEnabled() ? say.t.prestige.onlyPrivate : say.t.prestige.closed)
      return
    }
    const user = await UsersDB.getUserByPlatformAccount(platform, author.id)
    if (!user) return
    // already asked: the same message again, to see who is missing or to cancel
    const waiting = await PrestigeDB.getWaiting(user.id)
    if (waiting) {
      await replyPage(ctx, ASCENSION_PAGE, '', { ...await waitingView(say, waiting), hasNext: false })
      return
    }
    const preview = await PrestigeDB.preview(user.id)
    if (preview.refusal) await reply(ctx, refusalText(say, user.id, preview, preview.refusal))
    else if (asking) await replyPage(ctx, ASCENSION_PAGE, '', { ...question(say, preview), hasNext: false })
    else await reply(ctx, previewText(say, preview))
  }

  // restricted, so authorId is whoever clicked
  @Page({ name: ASCENSION_PAGE, restricted: true })
  static async answer(arg: string, _page: number, authorId: string, platform: Platform) {
    const say = await repliesFor(platform, authorId)
    const user = await UsersDB.getUserByPlatformAccount(platform, authorId)
    return { ...user ? await answerAscension(say, user.id, arg) : { content: say.t.prestige.gone }, hasNext: false }
  }
}
