import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { MAX_BIO_LENGTH } from '@girae/database/constants'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { commandText } from '../../services/commandText'

export default class BioCommand extends Command {
  static override info = {
    name: 'bio',
    ...commandText('bio'),
    aliases: ['biografia', 'biography']
  }

  @CommandArgument([{
    name: 'bio', type: CommandArgumentType.STRING, description: 'Sua nova biografia',
    guard: (v: string, ctx: IncomingCommand) => v.length <= MAX_BIO_LENGTH || fill(repliesIn(ctx.locale).t.profile.bioTooLong, { max: MAX_BIO_LENGTH }),
  }])
  static override async execute(ctx: IncomingCommand, args: { bio: string }) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    await UsersDB.updateUserProfile(user.id, { bio: args.bio })
    await reply(ctx, fill(repliesIn(ctx.locale).t.profile.bioSet, { bio: escapeMarkdown(args.bio) }))
  }
}
