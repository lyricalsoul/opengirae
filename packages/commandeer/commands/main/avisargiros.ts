import { Command, QuickView } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { repliesFor, repliesIn } from '@girae/common/replies'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { commandText } from '../../services/commandText'

export default class AvisarGirosCommand extends Command {
  static override info = {
    name: 'avisargiros',
    ...commandText('avisargiros'),
    aliases: ['avisogiros', 'avisagiros', 'drawalert'],
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const enabled = !user.notifyDrawsFull
    await UsersDB.setNotifyDrawsFull(user.id, enabled)
    const { alert } = repliesIn(ctx.locale).t.girar
    await reply(ctx, enabled ? alert.on : alert.off)
  }

  @QuickView({ name: 'draws-alert' })
  static async setAlert(arg: string, clickerUserId: string, platform: Platform): Promise<string> {
    const { t } = await repliesFor(platform, clickerUserId)
    const user = await UsersDB.getUserByPlatformAccount(platform, clickerUserId)
    if (!user) return t.common.error

    const enabled = arg === 'on'
    await UsersDB.setNotifyDrawsFull(user.id, enabled)
    return enabled ? t.girar.alert.on : t.girar.alert.off
  }
}
