import { UsersDB } from '@girae/database/users'
import { DONATION_REVERT_PENALTY_COINS } from '@girae/database/cards'
import { reply } from '@girae/common/dbos/messaging'
import { fill } from '@girae/i18n'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { confirmByAuthor } from '../prompts'
import { dmUser, oneItem } from '../users/dm'
import type { ItemKind } from '../items'
import { copies } from '../labels'

type Undone =
  | { ok: true; donorId: number; recipientId: number; units: { itemId: number; penalty: string }[] }
  // itemId: the one the recipient has nothing left to pay for
  | { ok: false; itemId?: number }

const PENALTY_LABEL: Record<string, string> = {
  card_returned: 'o mesmo card',
  entry_returned: 'o mesmo item',
  draw_taken: '1 giro',
  coins_taken: `${DONATION_REVERT_PENALTY_COINS} moedas`,
  same_tier_card_taken: 'outro card da mesma raridade',
  same_tier_entry_taken: 'outro item da mesma raridade',
}

const tally = <T>(values: T[]) => {
  const counts = new Map<T, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return counts
}

// the body of /doacaocancelar and /doacaocancelardisco
export async function undoDonation(ctx: IncomingCommand, kind: ItemKind, eventName: string, auditLogId: number, undo: (adminId: number) => Promise<Undone>): Promise<void> {
  const admin = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
  if (!admin) return

  if (!(await confirmByAuthor(ctx, eventName, {
    content: `⚠️ **Desfazer a doação \`#${auditLogId}\`?**\n\nIsso tira do destinatário o que ele recebeu. Para cada item que ele não tiver mais, cobra 1 giro; se não houver giro, ${DONATION_REVERT_PENALTY_COINS} moedas; se não houver moedas, outro item da mesma raridade.`,
  }))) return

  const result = await undo(admin.id)
  if (!result.ok) {
    await reply(ctx, result.itemId === undefined
      ? '🔍 Não encontrei uma doação com esse ID, ou ela já foi desfeita.'
      : `😅 Nada foi alterado: o destinatário não tem mais nada (item, giro, moedas ou item da mesma raridade) para cobrir o item \`${result.itemId}\`.`)
    return
  }

  const [donor, recipient] = await Promise.all([UsersDB.getUserById(result.donorId), UsersDB.getUserById(result.recipientId)])

  // the donor gets back exactly what they gave, whatever the recipient paid with
  const returned = tally(result.units.map(u => u.itemId))
  const list = (await kind.byIds([...returned.keys()])).map(i => `${i.label}${copies(returned.get(i.id)!)}`).join(', ')
  await dmUser(result.donorId, { kind: 'donationReverted', count: result.units.length, ...oneItem(kind.what, result.units[0]!.itemId) }, ({ t }) => fill(t.notices.donationReverted, { list }))

  const charged = [...tally(result.units.map(u => u.penalty))].map(([penalty, count]) => `${count}x ${PENALTY_LABEL[penalty] ?? penalty}`).join(', ')
  await reply(ctx, `↩️ Doação \`${auditLogId}\` desfeita: **${escapeMarkdown(donor?.displayName ?? '?')}** recebeu de volta o que doou para **${escapeMarkdown(recipient?.displayName ?? '?')}**.\n\nCobrado do destinatário: ${charged}.`)
}
