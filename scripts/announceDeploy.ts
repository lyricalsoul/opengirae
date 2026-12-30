// tells the staff which version is live: bun scripts/announceDeploy.ts <chat id> <topic id>. the last step of the deploy command, see docs/agent/04-dbos.md
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { commitSha, REPO_URL } from '../packages/common/version'

export type Comparison = { status: string; total_commits: number; commits: { sha: string; commit: { message: string } }[]; files?: { filename: string; status: string }[] }

const MAX_LISTED = 100
const COLLAPSE_OVER = 10
const code = (sha: string) => `<code>${sha.slice(0, 7)}</code>`

function duration(seconds: number) {
  const s = Math.round(seconds)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

function commitList({ commits, total_commits }: Comparison) {
  // github sends the oldest first
  const shown = [...commits].reverse().slice(0, MAX_LISTED)
  const items = shown.map(c => `<li><a href="${REPO_URL}/commit/${c.sha}">${code(c.sha)}</a> ${Bun.escapeHTML(c.commit.message.split('\n')[0]!)}</li>`)
  const rest = total_commits - shown.length
  const list = `<ul>${items.join('')}</ul>${rest > 0 ? `<p>and ${rest} more</p>` : ''}`
  return total_commits > COLLAPSE_OVER ? `<details><summary>Show commits</summary>${list}</details>` : list
}

// what /sync sends: names, descriptions and discord options
const changesCommandList = (files: Comparison['files'] = []) => files.some(f =>
  f.filename.startsWith('packages/i18n/texts/commands/') || f.filename === 'packages/i18n/texts/replies/options.pkl'
  || (f.filename.startsWith('packages/commandeer/commands/') && f.status !== 'modified'))

export function deployMessage(from: string | undefined, to: string, seconds: number, comparison?: Comparison) {
  if (from === to) return `<p>🔄 Bot restarted, still on ${code(to)}.</p>`

  const isRollback = comparison?.status === 'behind'
  const count = comparison?.total_commits ?? 0
  const commits = count === 1 ? '1 commit' : `${count} commits`
  const intro = isRollback ? `${count === 1 ? 'This commit is' : `These ${commits} are`} no longer live:` : `${commits} since ${from?.slice(0, 7)}:`
  return [
    `<h4>${isRollback ? '⏪ Rolled back to' : '🚀'} ${to.slice(0, 7)}${isRollback ? '' : ' is live'}</h4>`,
    comparison && count > 0 && `<p>${intro}</p>${commitList(comparison)}`,
    changesCommandList(comparison?.files) && '<p>⚠️ The command list changed. Someone needs to send <code>/sync</code>.</p>',
    `<footer>Deployed in ${duration(seconds)}</footer>`,
    from && `<tg-button-row><tg-button type="url" url="${REPO_URL}/compare/${isRollback ? `${to}...${from}` : `${from}...${to}`}">See the diff</tg-button></tg-button-row>`,
  ].filter(Boolean).join('\n')
}

async function compare(from: string, to: string): Promise<Comparison> {
  const res = await fetch(`${REPO_URL.replace('github.com', 'api.github.com/repos')}/compare/${from}...${to}`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`github answered ${res.status}`)
  const result = await res.json() as Comparison
  // asked this way github lists nothing for a rollback, so ask for the other way around
  return result.status === 'behind' ? { ...await compare(to, from), status: 'behind' } : result
}

// the first service the deploy replaces is the one this runs in, so its age is about how long the deploy took
async function containerAge() {
  const [stat, uptime] = await Promise.all([readFile('/proc/1/stat', 'utf8'), readFile('/proc/uptime', 'utf8')])
  const startTicks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19])
  return parseFloat(uptime) - startTicks / 100
}

if (import.meta.main) {
  const [chatId, topicId] = process.argv.slice(2)
  const to = commitSha ?? ''
  if (!chatId || !to) throw new Error('usage: announceDeploy.ts <chat id> [topic id], with GIT_COMMIT_SHA set')

  const stateFile = join(process.env.SCRATCH_DIR ?? '/app/scratch', 'last-announced-commit')
  const from = (await readFile(stateFile, 'utf8').catch(() => '')).trim() || undefined
  const seconds = await containerAge()
  // docker leaves a container alone when neither its image nor its settings changed
  if (from === to && seconds > 15 * 60) {
    console.log('Nothing was replaced, so there is nothing to announce')
    process.exit(0)
  }

  const comparison = from && from !== to
    ? await compare(from, to).catch(e => { console.error(`No commit list: ${e.message}`); return undefined })
    : undefined
  const send = () => fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendRichMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_thread_id: topicId ? Number(topicId) : undefined,
      disable_notification: from === to,
      // otherwise a /command in a commit title could be tapped and sent
      rich_message: { html: deployMessage(from, to, seconds, comparison), skip_entity_detection: true },
    }),
    signal: AbortSignal.timeout(20_000),
  })
  // bun prints the address of a failed request, which has the token, so only the message may get out
  let res: Response | undefined
  for (let attempt = 1; !res; attempt++) {
    res = await send().catch(e => { console.error(`Attempt ${attempt} didn't reach telegram: ${e.code ?? e.name}`); return undefined })
    if (!res && attempt === 3) process.exit(1)
    if (!res) await Bun.sleep(3000)
  }
  const json = await res.json() as { ok: boolean; description?: string }
  if (!json.ok) throw new Error(`telegram refused it: ${json.description}`)
  // only now, so a failed one is included in the next
  await writeFile(stateFile, to)
  console.log(`Announced ${to.slice(0, 7)}`)
}
