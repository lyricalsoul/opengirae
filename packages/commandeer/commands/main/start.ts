import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { PromoDB } from '@girae/database/promo'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { tradeByStartPayload } from '../../services/trade/kinds'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class StartCommand extends Command {
  static override info = {
    name: 'start',
    ...commandText('start'),
  }

  @CommandArgument([{ name: 'payload', type: CommandArgumentType.STRING, nullable: true, description: 'Parâmetro de inicialização' }])
  static override async execute(ctx: IncomingCommand, args: { payload?: string }) {
    const { t, num } = repliesIn(ctx.locale)
    const { platform, author, chat } = ctx.message
    const payload = args.payload ?? ''

    const trade = tradeByStartPayload.get(payload)
    if (trade) {
      if (!(await trade.openDm(author.id, chat.id))) await reply(ctx, t.start.tradeGone)
      return
    }

    // anything that isn't a code we know gets the welcome too, so /start always answers
    const user = /^[A-Z0-9]{6}$/i.test(payload)
      ? await UsersDB.ensureUser({ platform, platformId: author.id, displayName: author.name, avatarUrl: author.avatarUrl })
      : null
    const result = user ? await PromoDB.consumeCode(payload, user.id) : null
    if (!result?.ok) {
      await reply(ctx, t.start.welcome)
      return
    }

    const { coins, usedDraws } = result.appliedRewards
    const list = [
      coins ? fill(t.start.coins, { count: num(Number(coins)) }) : '',
      usedDraws ? fill(t.start.draws, { count: num(Number(usedDraws)) }) : '',
    ].filter(Boolean).join('\n')
    await reply(ctx, `${t.start.welcome}\n\n${fill(t.start.rewards, { list })}`)
  }
}
