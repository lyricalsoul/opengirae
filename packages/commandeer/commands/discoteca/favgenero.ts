import { DBOS } from '@dbos-inc/dbos-sdk'
import { Command, Page } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { genreGoals, goalsCommand, goalsPage } from '../../services/goals'

export default class FavgeneroCommand extends Command {
  static override info = {
    name: 'favgenero',
    ...commandText('favgenero'),
    aliases: ['favgenre', 'favgeneros', 'favgenres'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand) {
    await goalsCommand(ctx, genreGoals)
  }

  @Page({ name: 'favgenero', restricted: true })
  static async favgeneroListPage(_arg: string, page: number, authorId: string, platform: Platform) {
    return goalsPage(genreGoals, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
