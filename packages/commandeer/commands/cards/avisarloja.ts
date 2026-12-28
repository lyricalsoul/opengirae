import { Command, QuickView } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'
import { storeAlertButton } from '../../services/cards/storeAlert'

export default class AvisarLojaCommand extends Command {
  static override info = {
    name: 'avisarloja',
    ...commandText('avisarloja'),
    aliases: ['avisoloja', 'avisaloja', 'storealert'],
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const enabled = !user.notifyWishInStore
    await UsersDB.setNotifyWishInStore(user.id, enabled)
    const say = repliesIn(ctx.locale)
    await reply(ctx, { content: enabled ? say.t.wish.alert.on : say.t.wish.alert.off, buttons: [storeAlertButton(say, enabled ? 'off' : 'on')] })
  }

  @QuickView({ name: 'store-alert' })
  static async setAlert(arg: string, clickerUserId: string, platform: Platform) {
    const { t } = await repliesFor(platform, clickerUserId)
    const user = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!user) return t.common.error

    const enabled = arg === 'on'
    await UsersDB.setNotifyWishInStore(user.id, enabled)
    return enabled ? t.wish.alert.on : t.wish.alert.off
  }
}
