import { AuditDB } from '@girae/database/audit'
import { UsersDB } from '@girae/database/users'
import { reply, type ButtonSpec } from '@girae/common/dbos/messaging'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { mention } from '@girae/common/utilities/mention'
import { EMOJI } from '../../constants'

const DEFAULT_LIMIT_PER_DIRECTION = 5
const PAIR_PAGE_SIZE = 15
const ITEMS_LIST_LIMIT = 20

type BotPlatform = 'telegram' | 'discord'
type LoadOptions = NonNullable<Parameters<typeof AuditDB.getDonationHistory>[1]>
type DonationRow = Omit<Awaited<ReturnType<typeof AuditDB.getDonationHistory>>['rows'][number], 'cards' | 'subcategoryName'>

export interface DonationKind<R extends DonationRow> {
  command: string
  cancelCommand: string
  // goes after "doações": empty for cards
  of: string
  load: (userId: number, opts: LoadOptions) => Promise<{ rows: R[]; total: number }>
  // what was donated: a whole collection by name, or the items one by one
  donated: (row: R) => { all: string } | { items: string[] }
}

function formatDate(iso: string | Date): string {
  const d = new Date(iso)
  const date = d.toLocaleDateString('pt-BR')
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${date} às ${time}`
}

// clickable mention when linked on this platform, plain escaped name otherwise.
function nameOrMention(platform: BotPlatform, platformId: string | null, name: string | null): string {
  if (!name) return 'usuário removido'
  return platformId ? mention(platform, platformId, name) : escapeMarkdown(name)
}

// a donation has no item cap - keep this list bounded too.
function itemList(items: string[]): string {
  const more = items.length - ITEMS_LIST_LIMIT
  return `${items.slice(0, ITEMS_LIST_LIMIT).join(', ') || 'nada'}${more > 0 ? ` e mais ${more}` : ''}`
}

function renderEntry<R extends DonationRow>(kind: DonationKind<R>, row: R, platform: BotPlatform): string {
  const otherPartyLabel = row.direction === 'sent' ? 'Para' : 'De'
  const otherPartyName = row.direction === 'sent'
    ? nameOrMention(platform, row.recipientPlatformId, row.recipientName)
    : nameOrMention(platform, row.donorPlatformId, row.donorName)
  const donated = kind.donated(row)
  const statusLine = row.revertedAt
    ? `↩️ revertida por **${nameOrMention(platform, row.revertedByAdminPlatformId, row.revertedByAdminName)}** em ${formatDate(row.revertedAt)}`
    : `Pra cancelar: \`/${kind.cancelCommand} ${row.id}\``

  return [
    `\`#${row.id}\` · ${EMOJI.date} ${formatDate(row.createdAt)}`,
    `↳ **${otherPartyLabel}:** ${otherPartyName}`,
    `↳ 💱 ${'all' in donated ? donated.all : itemList(donated.items)}`,
    `↳ ${statusLine}`,
  ].join('\n')
}

function renderSection<R extends DonationRow>(kind: DonationKind<R>, title: string, emoji: string, rows: R[], total: number, limit: number, platform: BotPlatform): string {
  const countNote = total > limit ? ` (últimas ${limit} de ${total})` : ` (${total})`
  return `${emoji} **${title}**${countNote}\n\n${rows.map(r => renderEntry(kind, r, platform)).join('\n\n')}`
}

// runCommand buttons (not @Page) so isAdmin is re-checked on every click - @Page callbacks are resolved globally and never re-check guards, which would let a forged click page through anyone's history.
function buildPairNavButtons(command: string, target: string, target2: string, page: number, totalPages: number): ButtonSpec[] {
  const runCommand = (p: number) => ({ runCommand: { name: command, args: [target, target2, String(p)] } })
  return [
    ...(page > 1 ? [{ text: '⏮️', ...runCommand(1) }] : []),
    ...(page > 1 ? [{ text: '⬅️', ...runCommand(page - 1) }] : []),
    ...(page < totalPages ? [{ text: '➡️', ...runCommand(page + 1) }] : []),
    ...(totalPages - page > 1 ? [{ text: '⏭️', ...runCommand(totalPages) }] : []),
  ]
}

// the body of /doacoes and /doacoesdisco
export async function showDonationHistory<R extends DonationRow>(ctx: IncomingCommand, kind: DonationKind<R>, args: { target: string; target2?: string; page?: number }): Promise<void> {
  const platform = ctx.message.platform as BotPlatform
  const [target, target2] = await Promise.all([
    UsersDB.getUserByPlatformAccount(platform, args.target),
    args.target2 !== undefined ? UsersDB.getUserByPlatformAccount(platform, args.target2) : Promise.resolve(undefined),
  ])
  if (!target || (args.target2 !== undefined && !target2)) {
    await reply(ctx, '📛 Perfil ou perfis que inseriu não existem.')
    return
  }
  const targetMention = mention(platform, args.target, target.displayName)

  if (args.target2 !== undefined && target2) {
    if (target2.id === target.id) {
      await reply(ctx, '⚠️ **Aviso:** Os dois usuários são a mesma pessoa. Escolha usuários diferentes para realizar a comparação.')
      return
    }
    const target2Mention = mention(platform, args.target2, target2.displayName)

    const page = Math.max(1, args.page ?? 1)
    const { rows, total } = await kind.load(target.id, {
      limit: PAIR_PAGE_SIZE, offset: (page - 1) * PAIR_PAGE_SIZE, withUserId: target2.id, platform,
    })
    if (total === 0) {
      await reply(ctx, `📦 Nenhuma doação${kind.of} entre ${targetMention} e ${target2Mention}.`)
      return
    }

    const totalPages = Math.max(1, Math.ceil(total / PAIR_PAGE_SIZE))
    if (rows.length === 0) {
      await reply(ctx, `${EMOJI.page} Essa página não existe: são **${totalPages}** no total.`)
      return
    }

    const pageInfo = totalPages > 1 ? `\n\n${EMOJI.page} Página \`${page}\` de **${totalPages}** (${total} no total)` : ''
    const navButtons = buildPairNavButtons(kind.command, args.target, args.target2, page, totalPages)

    await reply(ctx, {
      content: `📦 **Histórico de doações${kind.of}**: ${targetMention} ↔ ${target2Mention}\n\n${rows.map(r => renderEntry(kind, r, platform)).join('\n\n')}${pageInfo}`,
      buttons: navButtons.length > 0 ? navButtons : undefined,
    })
    return
  }

  const [sent, received] = await Promise.all([
    kind.load(target.id, { limit: DEFAULT_LIMIT_PER_DIRECTION, direction: 'sent', platform }),
    kind.load(target.id, { limit: DEFAULT_LIMIT_PER_DIRECTION, direction: 'received', platform }),
  ])

  if (sent.total === 0 && received.total === 0) {
    await reply(ctx, `📦 ${targetMention} não tem nenhuma doação${kind.of} registrada.`)
    return
  }

  const sections = [
    sent.rows.length > 0 ? renderSection(kind, 'Doações feitas', '📤', sent.rows, sent.total, DEFAULT_LIMIT_PER_DIRECTION, platform) : undefined,
    received.rows.length > 0 ? renderSection(kind, 'Doações recebidas', '📥', received.rows, received.total, DEFAULT_LIMIT_PER_DIRECTION, platform) : undefined,
  ].filter((s): s is string => s !== undefined)

  // target.id (short) instead of args.target, which can be a huge raw platform id.
  const hint = `\n\n${EMOJI.search} \`/${kind.command} ${target.id} <ID ou @outro usuário>\` mostra todas as doações entre os dois.`

  await reply(ctx, `📦 **Histórico de doações${kind.of}**: ${targetMention}\n\n${sections.join('\n\n')}${hint}`)
}
