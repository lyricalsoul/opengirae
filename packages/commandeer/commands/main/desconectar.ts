import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { accountLabel } from '../../services/users/accounts'
import { dmUser } from '../../services/users/dm'

export default class DesconectarCommand extends Command {
  static override info = {
    name: 'desconectar',
    ...commandText('desconectar'),
    aliases: ['removerconta', 'rc', 'disconnect'],
  }

  @CommandArgument([{ name: 'id', type: CommandArgumentType.NUMBER }])
  static override async execute(ctx: IncomingCommand, { id }: { id: number }) {
    const texts = repliesIn(ctx.locale).t.accounts
    const me = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!me) return
    if (!(await UsersDB.disconnectAccount(me.id, id))) {
      await reply(ctx, texts.notConnected)
      return
    }
    if (id === me.id) {
      await reply(ctx, texts.left)
      return
    }

    const other = (await UsersDB.getUserById(id))!
    await reply(ctx, fill(texts.disconnected, { account: accountLabel(other) }))
    await dmUser(id, { kind: 'disconnected', by: me.id }, ({ t }) => fill(t.accounts.disconnected, { account: accountLabel(me) }))
  }
}
