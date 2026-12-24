import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { drawButton } from '../../services/gacha/drawsAlert'

export default class ColetarCommand extends Command {
  static override info = {
    name: 'coletar',
    ...commandText('coletar'),
    aliases: ['coletargiros', 'collect'],
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale)
    const { t, num, pick } = say
    const me = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!me) return

    const { collected, from, left } = await UsersDB.collectDraws(me.id)
    if (collected === 0) {
      await reply(ctx, t.accounts.nothingToCollect)
      return
    }
    await reply(ctx, {
      content: fill(t.accounts.collected, {
        draws: fill(pick(t.accounts.draws, collected), { count: num(collected) }),
        accounts: fill(pick(t.accounts.accounts, from), { count: from }),
        left: num(left),
      }),
      buttons: [drawButton(say)],
    })
  }
}
