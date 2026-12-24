import { Command } from '@girae/common/commands'
import { rawClient } from '@girae/common/queue'
import { reply, deleteMsg, recvPrompt } from '@girae/common/dbos/messaging'
import { DBOS } from '@dbos-inc/dbos-sdk'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { submissionItem } from '../../services/cards/cativeiro'
import { mention } from '@girae/common/utilities/mention'
import { buildCtx } from '../../services/syntheticCtx'
import { REVIEW_CHAT_ID, REVIEW_THREAD_ID } from '../cards/upload'
import type { IncomingCommand } from '@girae/common/commands/types'
import GirarCommand from './girar'
import { TRADES } from '../../services/trade/kinds'
import { fill } from '@girae/i18n'
import { repliesIn } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

const CATIVEIRO_CANCEL_EVENT = 'clear:cativeiroCancel'

export default class ClearCommand extends Command {
  static override info = {
    name: 'clear',
    ...commandText('clear'),
    aliases: ['cancel', 'cancelar'],
    useWorkflow: true,
  }

  @DBOS.workflow()
  static override async execute(ctx: IncomingCommand) {
    const { t } = repliesIn(ctx.locale)
    // must match girarClaim.ts's claimKey - was pointing at a dead namespace nothing wrote to
    const lockKey = `girar:active:${ctx.message.author.id}:${ctx.message.chat.id}`;
    const existingLock = await rawClient.get(lockKey);

    if (existingLock) {
      const lockData = JSON.parse(existingLock);
      const workflowID = lockData.workflowID;

      await rawClient.del(lockKey);

      if (workflowID) {
        await rawClient.del(`workflow:${workflowID}`);

        try {
          await DBOS.send(workflowID, { value: null }, GirarCommand.CATEGORY_SELECTED_EVENT);
          await DBOS.send(workflowID, { value: null }, GirarCommand.SUBCATEGORY_SELECTED_EVENT);
        } catch (e) { }
      }

      await reply(ctx, t.clear.drawCancelled);
      return;
    }

    let cancelledTrade = false;
    for (const trade of TRADES) cancelledTrade = await trade.cancel(ctx.message.author.id) || cancelledTrade;
    if (cancelledTrade) {
      await reply(ctx, t.clear.tradeCancelled);
      return;
    }

    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id);
    const pending = user ? await CardsDB.getPendingCativeiroSubmissions(user.id) : [];

    if (pending.length === 0) {
      await reply(ctx, t.clear.nothingPending);
      return;
    }

    const items: Awaited<ReturnType<typeof submissionItem>>[] = [];
    for (const submission of pending) items.push(await submissionItem(submission));
    const only = items.length === 1 ? items[0] : undefined;
    const messageId = await reply(ctx, {
      content: only ? fill(t.clear.ask, { item: only.label }) : t.clear.askWhich,
      eventName: CATIVEIRO_CANCEL_EVENT,
      restricted: 'author',
      options: [...pending.map((submission, i) => ({ title: only ? t.clear.yes : items[i]!.name, data: submission.id as number | null })), { title: t.clear.no, data: null }],
      ...(only ? {} : { rows: Array(items.length + 1).fill(1) }),
    });

    const selection = await recvPrompt<{ value: number | null, messageId?: string }>(CATIVEIRO_CANCEL_EVENT);
    const confirmedMessageId = selection?.messageId ?? messageId;

    const picked = pending.findIndex(submission => submission.id === selection?.value);
    if (picked === -1) {
      if (confirmedMessageId) await reply(ctx, { content: t.clear.kept, editMessageId: confirmedMessageId });
      return;
    }

    const result = await CardsDB.cancelCativeiroSubmission(pending[picked]!.id, user!.id);
    if (!result.ok) {
      await reply(ctx, { content: t.clear.alreadyReviewed, editMessageId: confirmedMessageId });
      return;
    }

    const { submission } = result;
    const item = items[picked]!;
    const reviewCtx = buildCtx('telegram', ctx.message.author.id, ctx.message.author.name, submission.reviewChatId ?? REVIEW_CHAT_ID, REVIEW_THREAD_ID);
    if (submission.reviewMessageId) await deleteMsg(reviewCtx, submission.reviewMessageId);
    await reply(reviewCtx, {
      content: `🚫 CANCELADO_PELO_USUÁRIO\n\n${mention(ctx.message.platform, ctx.message.author.id, ctx.message.author.name)} cancelou a submissão para ${item.kind.staffName} ${item.label}.`, // staff
      photoUrl: submission.mediaUrl,
      isVideo: submission.mediaType === 'video',
    });

    await reply(ctx, { content: t.clear.submissionCancelled, editMessageId: confirmedMessageId });
  }
}
