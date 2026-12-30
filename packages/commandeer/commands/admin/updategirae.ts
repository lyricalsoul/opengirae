import { Command } from '@girae/common/commands'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { reply } from '@girae/common/dbos/messaging'
import { AuditDB } from '@girae/database/audit'
import { UsersDB } from '@girae/database/users'
import { confirmByAuthor } from '../../services/prompts'
import type { IncomingCommand } from '@girae/common/commands/types'

const CONFIRM_EVENT = 'updategirae:confirm'

function isNearHourBoundary(now: Date): boolean {
  const minutes = now.getMinutes()
  return minutes >= 55 || minutes < 5
}

export default class UpdateGiraeCommand extends Command {
  static override info = {
    guards: ['isAdmin'],
    name: 'updategirae',
    description: 'Atualiza o ambiente de produção da Girae (staff)',
    usage: '/updategirae',
    useWorkflow: true
  }

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand) {
    const webhookUrl = process.env.DOKPLOY_PROD_WEBHOOK_URL
    if (!webhookUrl) return

    if (isNearHourBoundary(new Date())) {
      await reply(ctx, '❌ Espere a distribuição de giros da hora antes de atualizar.')
      return
    }

    if (!(await confirmByAuthor(ctx, CONFIRM_EVENT, { content: '⚠️ **Atenção!** Confira se a bot e as novas funções estão funcionando normalmente antes de atualizar a versão de produção da Giraê!' }))) return

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (user) await AuditDB.log(user.id, 'girae.update', {})

    const started = await fetch(webhookUrl, { method: 'POST', signal: AbortSignal.timeout(20_000) }).then(r => r.ok, () => false)
    await reply(ctx, started ? '✅ Aguarde enquanto o ambiente de prod é atualizado.' : '❌ O Dokploy não aceitou o pedido. Confira o painel e tente de novo.')
  }
}
