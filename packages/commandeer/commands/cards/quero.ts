import { DBOS } from '@dbos-inc/dbos-sdk'
import { Command, Page } from '@girae/common/commands'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { repliesFor } from '@girae/common/replies'
import { commandText } from '../../services/commandText'
import { collectionGoals, goalsCommand, goalsPage } from '../../services/goals'

export default class QueroCommand extends Command {
  static override info = {
    name: 'quero',
    ...commandText('quero'),
    useWorkflow: true,
  }

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand) {
    await goalsCommand(ctx, collectionGoals)
  }

  @Page({ name: 'quero', restricted: true })
  static async queroListPage(_arg: string, page: number, authorId: string, platform: Platform) {
    return goalsPage(collectionGoals, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
