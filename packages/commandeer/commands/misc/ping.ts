import { Command, Subcommand } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { commandQueue, responseQueue } from '@girae/common/queue'
import { getDittoMetadata } from '@girae/common/ditto'
import { commitShortSha, commitMessage, REPO_URL } from '@girae/common/version'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText, subText } from '../../services/commandText'

const BACKLOG_SLOW_THRESHOLD = 20
const BACKLOG_DOWN_THRESHOLD = 100

async function backlogStatus(): Promise<'ok' | 'slow' | 'down'> {
  const [commandCounts, responseCounts] = await Promise.all([
    commandQueue.getJobCounts('waiting', 'active'),
    responseQueue.getJobCounts('waiting', 'active'),
  ])
  const pending = commandCounts.waiting! + commandCounts.active! + responseCounts.waiting! + responseCounts.active!

  if (pending > BACKLOG_DOWN_THRESHOLD) return 'down'
  if (pending > BACKLOG_SLOW_THRESHOLD) return 'slow'
  return 'ok'
}

export default class PingCommand extends Command {
  static override info = {
    name: 'ping',
    ...commandText('ping'),
    aliases: ['pong'],
    discordEntrypointName: 'check',
  }

  static override async execute(cmd: IncomingCommand) {
    const [status, dittoMetadata] = await Promise.all([backlogStatus(), getDittoMetadata()])
    const texts = repliesIn(cmd.locale).t.ping
    const generator = dittoMetadata ? `${texts.online} (${dittoMetadata.engine} v${dittoMetadata.scheme})` : texts.offline
    const commitLine = commitShortSha ? `📦 **Commit**: \`${commitShortSha} ${commitMessage ?? ''}\``.trim() : undefined

    await reply(cmd, {
      content: [fill(texts.status, { status: texts[status] }), fill(texts.images, { status: generator }), commitLine].filter(Boolean).join('\n'),
      buttons: [{ text: texts.source, url: REPO_URL }],
    })
  }

  @Subcommand({ name: 'pong', description: subText('ping', 'pong') })
  static async pongSub(cmd: IncomingCommand) {
    await reply(cmd, '🏓 gnoP')
  }
}
