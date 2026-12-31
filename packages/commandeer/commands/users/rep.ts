import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { BlocksDB } from '@girae/database/blocks'
import type { IncomingCommand } from '@girae/common/commands/types'
import { mention } from '@girae/common/utilities/mention'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

export default class RepCommand extends Command {
  static override info = {
    name: 'rep',
    ...commandText('rep'),
    aliases: ['reputacao', 'reputação'],
  }

  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    const { t } = repliesIn(ctx.locale)
    const targetPlatformId = args.target

    if (targetPlatformId === ctx.message.author.id) {
      await reply(ctx, t.profile.rep.self)
      return
    }

    const giver = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!giver) return

    const alreadyGiven = () => reply(ctx, t.profile.rep.already)
    if (giver.hasGivenRepToday) {
      await alreadyGiven()
      return
    }

    const target = await UsersDB.getUserByPlatformAccount(ctx.message.platform, targetPlatformId)
    if (!target) {
      await reply(ctx, t.common.targetNeverUsed)
      return
    }

    if (await BlocksDB.areBlocked(giver.id, target.id)) {
      await reply(ctx, t.common.unreachable)
      return
    }

    if (!(await UsersDB.giveReputation(giver.id, target.id))) {
      await alreadyGiven()
      return
    }

    const targetName = mention(ctx.message.platform, targetPlatformId, target.displayName)
    await reply(ctx, fill(t.profile.rep.done, { name: targetName }))
  }
}
