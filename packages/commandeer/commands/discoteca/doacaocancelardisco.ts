import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { AuditDB } from '@girae/database/audit'
import type { IncomingCommand } from '@girae/common/commands/types'
import { discotecaItems } from '../../services/items'
import { undoDonation } from '../../services/donations/undo'

// at most 25 characters: the button data also carries the workflow id, and telegram allows 64 bytes
const CONFIRM_EVENT = 'cancelardisco:confirm'

export default class DoacaoCancelarDiscoCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'doacaocancelardisco',
    description: 'Reverte uma doação da Discoteca (/doardisco ou /doarclcdisco) - o ID vem do histórico de doações (staff)',
    usage: '/doacaocancelardisco <ID da doação>',
    aliases: ['canceladoacaodisco'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'auditLogId', type: CommandArgumentType.NUMBER, description: 'ID do log de auditoria da doação' }])
  static override async execute(ctx: IncomingCommand, args: { auditLogId: number }) {
    await undoDonation(ctx, discotecaItems, CONFIRM_EVENT, args.auditLogId, async adminId => {
      const result = await AuditDB.revertDiscotecaDonation(args.auditLogId, adminId)
      if (!result.ok) return { ok: false, itemId: result.reason === 'nothing_to_penalize' ? result.entryId : undefined }
      return { ...result, units: result.unitOutcomes.map(u => ({ itemId: u.donatedEntryId, penalty: u.penalty })) }
    })
  }
}
