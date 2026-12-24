import { Command, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { discoCativeiro, cativeirosPage } from '../../services/cards/cativeiro'
import { commandText } from '../../services/commandText'

export default class CativeirosdiscoCommand extends Command {
  static override info = {
    name: 'cativeirosdisco',
    ...commandText('cativeirosdisco'),
  }

  static override async execute(ctx: IncomingCommand) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    const page = viewer && await cativeirosPage(discoCativeiro, viewer.id, 0, ctx.message.platform, repliesIn(ctx.locale))
    if (page) await replyPage(ctx, 'cativeirosdisco', String(viewer.id), page)
  }

  @Page({ name: 'cativeirosdisco', restricted: true })
  static async cativeirosPage(arg: string, page: number, authorId: string, platform: Platform) {
    return cativeirosPage(discoCativeiro, Number(arg), page, platform, await repliesFor(platform, authorId))
  }
}
