import { Command, Subcommand, Page } from '@girae/common/commands'
import { replyPage } from '@girae/common/dbos/messaging'
import type { IncomingCommand, Platform } from '@girae/common/commands/types'
import { UsersDB } from '@girae/database/users'
import { SettingsDB } from '@girae/database/settings'
import { RankDB, type RankPosition } from '@girae/database/rank'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { resolveDisplayEmoji } from '@girae/common/utilities/customEmoji'
import { fill } from '@girae/i18n'
import { repliesFor, repliesIn, type Replies } from '@girae/common/replies'
import { commandText, replyUsage, subText } from '../../services/commandText'

const PAGE_SIZE = 10

type RankFetchers = { emoji: string; top: typeof RankDB.getTopByReputation; position: typeof RankDB.getReputationPosition }

const RANKS = {
  rep: { emoji: '🌠', top: RankDB.getTopByReputation, position: RankDB.getReputationPosition },
  dinheiro: { emoji: '💰', top: RankDB.getTopByCoins, position: RankDB.getCoinsPosition },
  cards: { emoji: '🃏', top: RankDB.getTopByCardCount, position: RankDB.getCardCountPosition },
  prestigio: { emoji: '🌀', top: RankDB.getTopByPrestige, position: RankDB.getPrestigePosition },
  maiscat: { emoji: '👑', top: RankDB.getTopByCativeiroCount, position: RankDB.getCativeiroCountPosition },
} satisfies Record<string, RankFetchers>

type RankType = keyof typeof RANKS | 'cativeiros'

type PrivacyRow = { userId: number; displayName: string; privacyMode: boolean; platformId: string | null }

function nameFor(row: PrivacyRow, viewerId: number, platform: Platform): string {
  const inner = UsersDB.isViewable(viewerId, { id: row.userId, privacyMode: row.privacyMode }) && row.platformId
    ? mention(platform, row.platformId, row.displayName)
    : escapeMarkdown(row.displayName)
  return `**${inner}**`
}

async function renderPage(type: RankType, page: number, viewerPlatformId: string, platform: Platform, { t, num, pick, pageOf }: Replies) {
  const viewer = await UsersDB.getUserByPlatformAccount(platform, viewerPlatformId)
  if (!viewer) return null
  if (type === 'prestigio' && !await SettingsDB.isPrestigeEnabled()) return { content: t.prestige.closed, hasNext: false, totalPages: 1 }

  const offset = page * PAGE_SIZE
  const texts = t.rank[type]
  const amount = (value: number) => fill(pick(texts.value, value), { count: num(value) })
  const line = (e: PrivacyRow, i: number, score: string) => `${offset + i + 1}. ${nameFor(e, viewer.id, platform)} — ${score}`
  let emoji = '❤️‍🔥'
  let rows: string[]
  let total: number
  let position: RankPosition | undefined

  if (type === 'cativeiros') {
    const [entries, pos] = await Promise.all([RankDB.getTopByCativeiro(platform, PAGE_SIZE, offset), RankDB.getCativeiroPosition(viewer.id)])
    total = entries[0]?.total ?? 0
    position = pos
    rows = entries.map((e, i) => line(e, i, `\`${e.cardId}\`. ${resolveDisplayEmoji(e.customEmoji, e.rarityEmoji, platform === 'telegram')} _${escapeMarkdown(e.cardName)}_ \`x${e.count}\``))
  } else {
    const rank = RANKS[type]
    const [entries, pos] = await Promise.all([rank.top(platform, PAGE_SIZE, offset), rank.position(viewer.id)])
    emoji = rank.emoji
    total = entries[0]?.total ?? 0
    position = pos
    rows = entries.map((e, i) => line(e, i, amount(e.value)))
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const positionLine = position ? `\n\n${emoji} ${fill(t.rank.position, { rank: num(position.rank), total: num(position.total), value: amount(position.value) })}` : ''

  return {
    content: `${emoji} **${texts.title}**\n\n${rows.join('\n') || t.rank.empty}${pageOf(page, totalPages, '\n\n')}${positionLine}`,
    hasNext: page < totalPages - 1,
    totalPages,
  }
}

export default class RankCommand extends Command {
  static override info = {
    name: 'rank',
    ...commandText('rank'),
    aliases: ['ranking', 'top'],
  }

  static override async execute(ctx: IncomingCommand) {
    await replyUsage(ctx, this.info)
  }

  @Subcommand({ name: 'rep', description: subText('rank', 'rep') })
  static async rep(ctx: IncomingCommand) {
    await RankCommand.showPage('rep', ctx)
  }

  @Subcommand({ name: 'dinheiro', description: subText('rank', 'dinheiro'), aliases: ['coins', 'moedas'] })
  static async dinheiro(ctx: IncomingCommand) {
    await RankCommand.showPage('dinheiro', ctx)
  }

  @Subcommand({ name: 'cards', description: subText('rank', 'cards'), aliases: ['cartas'] })
  static async cards(ctx: IncomingCommand) {
    await RankCommand.showPage('cards', ctx)
  }

  @Subcommand({ name: 'cativeiros', description: subText('rank', 'cativeiros') })
  static async cativeiros(ctx: IncomingCommand) {
    await RankCommand.showPage('cativeiros', ctx)
  }

  @Subcommand({ name: 'maiscat', description: subText('rank', 'maiscat') })
  static async maiscat(ctx: IncomingCommand) {
    await RankCommand.showPage('maiscat', ctx)
  }

  @Subcommand({ name: 'prestigio', description: subText('rank', 'prestigio'), aliases: ['prestígio', 'prestige'] })
  static async prestigio(ctx: IncomingCommand) {
    await RankCommand.showPage('prestigio', ctx)
  }

  static async showPage(type: RankType, ctx: IncomingCommand) {
    const page = await renderPage(type, 0, ctx.message.author.id, ctx.message.platform, repliesIn(ctx.locale))
    if (page) await replyPage(ctx, 'rank', type, page)
  }

  @Page({ name: 'rank', restricted: true })
  static async rankPage(arg: string, page: number, authorId: string, platform: Platform) {
    return renderPage(arg as RankType, page, authorId, platform, await repliesFor(platform, authorId))
  }
}
