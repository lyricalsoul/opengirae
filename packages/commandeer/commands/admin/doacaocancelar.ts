import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { AuditDB } from '@girae/database/audit'
import type { IncomingCommand } from '@girae/common/commands/types'
import { cardItems } from '../../services/items'
import { undoDonation } from '../../services/donations/undo'

const CONFIRM_EVENT = 'doacaocancelar:confirm'

export default class DoacaoCancelarCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'doacaocancelar',
    description: 'Reverte uma doação (/doar ou /doarclc) - o ID vem do histórico de doações no site de staff (staff)',
    usage: '/doacaocancelar <ID da doação>',
    aliases: ['canceladoacao'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'auditLogId', type: CommandArgumentType.NUMBER, description: 'ID do log de auditoria da doação' }])
  static override async execute(ctx: IncomingCommand, args: { auditLogId: number }) {
    await undoDonation(ctx, cardItems, CONFIRM_EVENT, args.auditLogId, async adminId => {
      const result = await AuditDB.revertDonation(args.auditLogId, adminId)
      if (!result.ok) return { ok: false, itemId: result.reason === 'nothing_to_penalize' ? result.cardId : undefined }
      return { ...result, units: result.unitOutcomes.map(u => ({ itemId: u.donatedCardId, penalty: u.penalty })) }
    })
  }
}
