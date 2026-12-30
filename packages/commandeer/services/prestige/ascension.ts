import { DBOS } from '@dbos-inc/dbos-sdk'
import { NotificationsDB, type Notice } from '@girae/database/notifications'
import { PrestigeDB, type Ascension, type AscensionAccount, type AscensionPreview, type AscensionRefusal } from '@girae/database/prestige'
import { ASCENSION_WAIT_DAYS, POINTS_FOR_FIRST, pointsFor } from '@girae/database/prestigeRules'
import { SettingsDB } from '@girae/database/settings'
import { UsersDB } from '@girae/database/users'
import { SITE_JOB_MAX_AGE_MS, type AscendAnswer } from '@girae/common/queue/site'
import { reply, type PageView } from '@girae/common/dbos/messaging'
import { repliesIn, type Replies } from '@girae/common/replies'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { fill, type Locale } from '@girae/i18n'
import { accountLabel } from '../users/accounts'
import { dmCtx, dmUser } from '../users/dm'

export const ASCENSION_PAGE = 'ascender'
const QUESTION_MS = 60 * 60 * 1000

type View = Pick<PageView, 'content' | 'extraRows'>
type Row = NonNullable<PageView['extraRows']>[number]
const button = (text: string, arg: string): Row[number] => ({ text, arg, page: 0 })

const counted = ({ t, num, pick }: Replies, what: 'cards' | 'collections' | 'entries' | 'coins', count: number, bold = false) =>
  fill(pick(t.prestige[what], count), { count: bold ? `**${num(count)}**` : num(count) })

// "9.337 cards e 1.472.312 moedas", without what there is none of
function losses(say: Replies, accounts: AscensionAccount[]): string {
  const sum = (of: (a: AscensionAccount) => number) => accounts.reduce((total, a) => total + of(a), 0)
  const all = ([['cards', sum(a => a.cards.count)], ['entries', sum(a => a.entries.count)], ['coins', sum(a => a.coins)]] as const)
    .filter(([, count]) => count > 0).map(([what, count]) => counted(say, what, count, true))
  const last = all.pop() ?? ''
  return all.length ? fill(say.t.prestige.and, { first: all.join(', '), last }) : last
}

export function refusalText(say: Replies, userId: number, { points, accounts }: AscensionPreview, refusal: AscensionRefusal): string {
  const { t, num, date } = say
  if (refusal.reason === 'poor') return fill(t.prestige.poor, { points: num(points), first: num(POINTS_FOR_FIRST) })
  const texts = t.prestige[refusal.reason]
  const account = accounts.find(a => a.id === refusal.userId)!
  return fill(account.id === userId ? texts.mine : texts.other, { account: accountLabel(account), date: refusal.reason === 'recent' ? date(refusal.until) : '' })
}

export function previewText(say: Replies, { accounts, points, prestige }: AscensionPreview): string {
  const { t, num, pick } = say
  const total = (pile: 'cards' | 'collections' | 'entries') => accounts.reduce((sum, a) => ({ count: sum.count + a[pile].count, points: sum.points + a[pile].points }), { count: 0, points: 0 })
  const lines = ([['🃏', 'cards'], ['📂', 'collections'], ['💽', 'entries']] as const).flatMap(([emoji, what]) => {
    const { count, points } = total(what)
    return count ? `${emoji} ${fill(t.prestige.line, { what: counted(say, what, count), points: num(points) })}` : []
  })
  const coins = accounts.reduce((sum, a) => sum + a.coins, 0)
  if (coins) lines.push(`💰 ${fill(t.prestige.line, { what: t.prestige.coinsLine, points: num(coins) })}`)
  const has = (a: AscensionAccount) => a.cards.count ? `: ${counted(say, 'cards', a.cards.count)}` : a.coins ? `: ${counted(say, 'coins', a.coins)}` : ''
  return [
    `${t.prestige.title}\n\n${fill(t.prestige.worth, { prestige })}`,
    lines.join('\n'),
    fill(t.prestige.totalLine, { points: num(points), missing: num(pointsFor(prestige + 1) - points), next: prestige + 1 }),
    accounts.length > 1 ? `${t.prestige.whichAccounts}\n${accounts.map(a => `${accountLabel(a)}${has(a)}`).join('\n')}` : '',
    pick(t.prestige.whatGoes, accounts.length),
    t.prestige.howToConfirm,
  ].filter(Boolean).join('\n\n')
}

// the button carries what was promised and when, because an old question shows old numbers
export function question(say: Replies, { accounts, prestige }: AscensionPreview): View {
  const { t, pick } = say
  return {
    content: [
      fill(t.prestige.ask, { prestige }),
      fill(pick(t.prestige.willLose, accounts.length), { count: accounts.length, what: losses(say, accounts) }),
      t.prestige.noUndo,
    ].join('\n\n'),
    extraRows: [[button(t.prestige.ascend, `y${prestige}-${Date.now().toString(36)}`), button(t.common.cancel, 'n')]],
  }
}

export async function waitingView({ t }: Replies, { id }: Ascension): Promise<View> {
  const lines = (await PrestigeDB.getMembers(id)).map(m => `${m.acceptedAt ? '✅' : '⏳'} ${m.asked ? accountLabel(m) : fill(t.prestige.emptyAccount, { account: accountLabel(m) })}`)
  return { content: `${t.prestige.waiting}\n\n${lines.join('\n')}`, extraRows: [[button(t.common.cancel, `c${id}`)]] }
}

type Members = Awaited<ReturnType<typeof PrestigeDB.getMembers>>

// who refused, or didn't answer in time
const whoStopped = (members: Members, { status, refusedBy }: Ascension) => members.find(m => status === 'refused' ? m.id === refusedBy : !m.acceptedAt)

function endedNotice(members: Members, ascension: Ascension): Notice {
  const by = whoStopped(members, ascension)?.id ?? 0
  if (ascension.status === 'refused') return { kind: 'ascendRefused', by }
  if (ascension.status === 'expired') return { kind: 'ascendExpired', by }
  return ascension.status === 'done' ? { kind: 'ascended', prestige: ascension.received ?? 0 } : { kind: 'ascendChanged' }
}

// how it ended, for the player who asked
function endedText({ t, date, pick }: Replies, members: Members, ascension: Ascension): string | undefined {
  const { status, promised, received } = ascension
  const who = whoStopped(members, ascension)
  const account = who ? accountLabel(who) : '?'
  if (status === 'refused' || status === 'expired') return fill(t.prestige[status], { account })
  if (status === 'changed') return received === null ? t.prestige.changed : fill(t.prestige.worthLess, { now: received, before: promised })
  if (status !== 'done') return
  const again = new Date(Date.now() + ASCENSION_WAIT_DAYS * 24 * 60 * 60 * 1000)
  return `${fill(t.prestige.done, { prestige: received ?? 0 })}\n\n${pick(t.prestige.backToZero, members.filter(m => m.asked).length)}\n${fill(t.prestige.afterwards, { date: date(again) })}`
}

// false: they have a chat, and it didn't arrive
async function messageAccount(me: AscensionAccount, account: AscensionAccount, ascensionId: number): Promise<boolean> {
  const dm = await dmCtx(account.id)
  // without a chat, they answer on the site
  if (!dm) return true
  const theirs = dm.say.t
  return !!await reply(dm.ctx, {
    sound: true,
    content: [
      fill(theirs.prestige.askOther, { account: accountLabel(me) }),
      `${fill(theirs.prestige.willLose.one, { what: losses(dm.say, [account]) })} ${fill(theirs.prestige.whoGets, { name: escapeMarkdown(me.displayName) })}`,
      `${theirs.prestige.onlyYours}\n${theirs.prestige.noUndo}`,
    ].join('\n\n'),
    buttons: ([['accept', 'a', 'success'], ['refuse', 'd', 'danger']] as const)
      .map(([text, action, color]) => ({ text: theirs.prestige[text], color, page: { handler: ASCENSION_PAGE, arg: `${action}${ascensionId}`, page: 0 } })),
  })
}

async function start(locale: Locale, userId: number, promised: number): Promise<View> {
  const say = repliesIn(locale)
  const { t } = say
  const result = await PrestigeDB.request(userId, promised)
  if (!result.ok) {
    const { refusal, prestige } = result.preview
    return { content: refusal ? refusalText(say, userId, result.preview, refusal) : fill(t.prestige.worthLess, { now: prestige, before: promised }) }
  }
  const { ascension, accounts } = result
  if (ascension.status !== 'waiting') return { content: endedText(say, await PrestigeDB.getMembers(ascension.id), ascension)! }

  const me = accounts.find(a => a.id === userId)!
  for (const account of accounts.filter(a => a.asked && a.id !== userId)) {
    await NotificationsDB.add(account.id, { kind: 'ascendAsk', by: userId, ascensionId: ascension.id })
    if (!await messageAccount(me, account, ascension.id)) {
      await PrestigeDB.cancel(userId, ascension.id)
      return { content: fill(t.prestige.unreachable, { account: accountLabel(account) }) }
    }
  }
  return waitingView(say, ascension)
}

// workflows, so a restart halfway doesn't leave an account unasked or the player untold
const startAscension = DBOS.registerWorkflow(start, { name: 'startAscension' })
const ANSWER = 'answer'
const ANSWER_WAIT_SECONDS = 15

// the page only waits for the request itself. a message that doesn't arrive cancels nothing here, because the question is on the site too
const startOnSite = DBOS.registerWorkflow(async (userId: number, promised: number) => {
  const result = await PrestigeDB.request(userId, promised)
  if (!result.ok || result.ascension.status !== 'waiting') {
    await DBOS.setEvent<AscendAnswer>(ANSWER, result.ok && result.ascension.status === 'done' ? 'done' : 'no')
    return
  }
  const { ascension, accounts } = result
  const others = accounts.filter(a => a.asked && a.id !== userId)
  for (const { id } of others) await NotificationsDB.add(id, { kind: 'ascendAsk', by: userId, ascensionId: ascension.id })
  await DBOS.setEvent<AscendAnswer>(ANSWER, 'waiting')
  const me = accounts.find(a => a.id === userId)!
  for (const account of others) await messageAccount(me, account, ascension.id)
}, { name: 'startAscensionOnSite' })

export async function ascendFromSite({ userId, promised }: { userId: number; promised: number }, askedAt: number): Promise<AscendAnswer | undefined> {
  // the page gave up, and the player may have changed their mind
  if (Date.now() - askedAt > SITE_JOB_MAX_AGE_MS || !await SettingsDB.isPrestigeEnabled()) return 'no'
  const { workflowID } = await DBOS.startWorkflow(startOnSite)(userId, promised)
  return await DBOS.getEvent<AscendAnswer>(workflowID, ANSWER, ANSWER_WAIT_SECONDS) ?? undefined
}

const tellEnded = DBOS.registerWorkflow(drainAscensions, { name: 'tellEndedAscensions' })

// what the message turns into after a click. userId is whoever clicked
export async function answerAscension(say: Replies, userId: number, arg: string): Promise<View> {
  const { t } = say
  if (!await SettingsDB.isPrestigeEnabled()) return { content: t.prestige.closed }
  if (arg === 'n') return { content: t.prestige.cancelled }
  const [, promised, asked] = /^y(\d{1,6})-([\da-z]{1,9})$/.exec(arg) ?? []
  if (promised) {
    if (Date.now() - parseInt(asked!, 36) > QUESTION_MS) return { content: t.common.actionExpired }
    // named after the question, so the same click running twice gets the same answer
    return (await DBOS.startWorkflow(startAscension, { workflowID: `ascend:${userId}:${arg}` })(say.locale, userId, Number(promised))).getResult()
  }

  const [, action, digits] = /^([acd])(\d{1,9})$/.exec(arg) ?? []
  const id = Number(digits)
  if (action === 'c' && await PrestigeDB.cancel(userId, id)) return { content: t.prestige.cancelled }
  const answered = action === 'a' ? await PrestigeDB.accept(userId, id) : action === 'd' ? await PrestigeDB.refuse(userId, id) : undefined
  if (!answered) return { content: t.prestige.gone }
  await DBOS.startWorkflow(tellEnded)()
  if (action === 'd') return { content: t.prestige.youRefused }
  return { content: fill(t.prestige.accepted, { account: accountLabel((await UsersDB.getUserById(answered.userId))!) }) }
}

export async function drainAscensions(): Promise<void> {
  if (!await SettingsDB.isPrestigeEnabled()) return
  await PrestigeDB.expireOld()
  for (const ascension of await PrestigeDB.claimEnded()) {
    const members = await PrestigeDB.getMembers(ascension.id)
    await dmUser(ascension.userId, endedNotice(members, ascension), say => ({ sound: true, content: endedText(say, members, ascension)! }))
  }
}
