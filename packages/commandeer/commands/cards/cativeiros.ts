import { Command, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor, repliesIn } from '@girae/common/replies'
import { cardCativeiro, cativeirosPage, filterFromArg, ALL_CATIVEIROS } from '../../services/cards/cativeiro'
import { commandText } from '../../services/commandText'

export default class CativeirosCommand extends Command {
  static override info = {
    name: 'cativeiros',
    ...commandText('cativeiros'),
  }

  static override async execute(ctx: IncomingCommand) {
    const viewer = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    const page = viewer && await cativeirosPage(cardCativeiro, viewer.id, 0, ctx.message.platform, repliesIn(ctx.locale))
    if (page) await replyPage(ctx, 'cativeiros', ALL_CATIVEIROS, page)
  }

  @Page({ name: 'cativeiros', restricted: true })
  static async cativeirosPage(arg: string, page: number, authorId: string, platform: Platform) {
    const viewer = await UsersDB.getUserByPlatformAccount(platform, authorId)
    return viewer ? cativeirosPage(cardCativeiro, viewer.id, page, platform, await repliesFor(platform, authorId), filterFromArg(arg)) : null
  }
}
