import { Command, CommandArgument, CommandArgumentType } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB, HIPOTECA_RARITY_NAME } from '@girae/database/cards'
import { AuditDB } from '@girae/database/audit'
import { reply } from '@girae/common/dbos/messaging'
import { confirmByAuthor } from '../../services/prompts'
import { dmUser } from '../../services/users/dm'
import { resolveStaffAndTarget } from '../../services/users/staffGrant'
import type { IncomingCommand } from '@girae/common/commands/types'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { capLines } from '@girae/common/utilities/capLines'

const CONFIRM_EVENT = 'hipoteca:confirm'

type Target = { id: number; displayName: string }

export default class HipotecaCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'hipoteca',
    description: 'Hipoteca (ou devolve) os cards lendários de um usuário (staff)',
    usage: '/hipoteca @usuário (ou em resposta ao usuário)',
    useWorkflow: true,
  }

  @DBOS.workflow()
  @CommandArgument([{ name: 'target', type: CommandArgumentType.USER_MENTION }])
  static override async execute(ctx: IncomingCommand, args: { target: string }) {
    const resolved = await resolveStaffAndTarget(ctx, args.target)
    if (!resolved) return
    const { staff, target } = resolved

    const activeSession = await CardsDB.getActiveHipotecaSession(target.id)
    if (activeSession) {
      await HipotecaCommand.confirmAndReturn(ctx, staff.id, target, activeSession)
      return
    }

    await HipotecaCommand.confirmAndApply(ctx, staff.id, target)
  }

  static async confirmAndApply(ctx: IncomingCommand, staffId: number, target: Target) {
    const owned = await CardsDB.getUserCardsByRarityName(target.id, HIPOTECA_RARITY_NAME)
    if (owned.length === 0) {
      await reply(ctx, `😅 **${escapeMarkdown(target.displayName)}** não tem nenhum card lendário para hipotecar.`)
      return
    }

    const list = capLines(owned.map(c => `${c.rarityEmoji} \`${c.cardId}\`. ${escapeMarkdown(c.name)} (\`${c.count}x\`)`))
    if (!(await confirmByAuthor(ctx, CONFIRM_EVENT, { content: `🔒 Hipotecar **${owned.length}** card(s) lendário(s) de **${escapeMarkdown(target.displayName)}**?\n\n${list}` }))) return

    const result = await CardsDB.applyHipoteca(target.id, staffId)
    if (!result.ok) {
      await reply(ctx, '😅 Não deu certo — talvez já exista uma hipoteca ativa pra esse usuário. Tente de novo.')
      return
    }

    await AuditDB.log(staffId, 'user.hipotecaApply', { targetUserId: target.id, cardCount: result.cards.length })

    await dmUser(target.id, { kind: 'cardsHeld' }, ({ t }) => t.notices.cardsHeld)

    await reply(ctx, `🔒 Pronto! **${result.cards.length}** card(s) lendário(s) de **${escapeMarkdown(target.displayName)}** foram hipotecados.`)
  }

  static async confirmAndReturn(
    ctx: IncomingCommand,
    staffId: number,
    target: Target,
    session: NonNullable<Awaited<ReturnType<typeof CardsDB.getActiveHipotecaSession>>>,
  ) {
    const list = capLines(session.holdings.map(c => `${c.rarityEmoji} \`${c.cardId}\`. ${escapeMarkdown(c.name)} (\`${c.count}x\`)`))
    if (!(await confirmByAuthor(ctx, CONFIRM_EVENT, { content: `🔓 Devolver **${session.holdings.length}** card(s) lendário(s) para **${escapeMarkdown(target.displayName)}**?\n\n${list}` }))) return

    const result = await CardsDB.liftHipoteca(session.id)
    if (!result) {
      await reply(ctx, '😅 Não deu certo — essa hipoteca já não existe mais.')
      return
    }

    await AuditDB.log(staffId, 'user.hipotecaReturn', { targetUserId: target.id, cardCount: result.cards.length })

    await dmUser(target.id, { kind: 'cardsReturned' }, ({ t }) => t.notices.cardsReturned)

    await reply(ctx, `🔓 Pronto! **${result.cards.length}** card(s) lendário(s) foram devolvidos para **${escapeMarkdown(target.displayName)}**.`)
  }
}
