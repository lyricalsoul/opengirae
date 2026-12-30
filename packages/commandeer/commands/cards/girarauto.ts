import { Command, Page } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { normalizeText } from '@girae/common/utilities/normalizeText'
import { UsersDB } from '@girae/database/users'
import type { IncomingCommand } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { outOfDrawsMessage } from '../../services/gacha/outOfDraws'
import { planBatch, runBatch, type BatchWhere } from '../../services/gacha/draw'
import { claimGirar, releaseGirar } from '../../services/gacha/girarClaim'
import { sendBulkDraws, bulkDrawPage } from '../../services/gacha/bulkDrawSummary'
import { resolveCategoryByIdOrName } from '../../services/commandArguments'
import { repliesIn } from '@girae/common/replies'
import { fill } from '@girae/i18n'
import { escapeMarkdown } from '@girae/common/utilities/markdown'
import { replyUsage, commandText } from '../../services/commandText'

export function parseQuantity(raw: string | undefined, remaining: number): number | null {
  if (!raw) return null
  const normalized = raw.toLowerCase()
  if (normalized === '*' || normalized === 'all' || normalized === 'tudo') return remaining
  const n = parseInt(raw, 10)
  return (isNaN(n) || n <= 0) ? null : n
}

const DISCOTECA_WORDS: [RegExp, ('album' | 'single')[]][] = [
  [/^disco(teca)?$/, ['album', 'single']],
  [/^(album|albuns|albums)$/, ['album']],
  [/^singles?$/, ['single']],
]

// '/girarauto 10 albuns': the discoteca isn't in the categories table, so its names are here
export const discotecaTypes = (filter: string) => DISCOTECA_WORDS.find(([word]) => word.test(normalizeText(filter)))?.[1]

export default class GirarAutoCommand extends Command {
  static override info = {
    name: 'girarauto',
    ...commandText('girarauto'),
  }

  static override async execute(ctx: IncomingCommand) {
    const say = repliesIn(ctx.locale);
    const { t } = say;
    const authorId = ctx.message.author.id;
    const chatId = ctx.message.chat.id;
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, authorId);
    if (!user) return;

    const remaining = user.maxDraws - user.usedDraws;
    if (remaining <= 0) {
      await reply(ctx, outOfDrawsMessage(say, user));
      return;
    }

    const requested = parseQuantity(ctx.args[0], remaining);
    if (requested === null) {
      await replyUsage(ctx, GirarAutoCommand.info);
      return;
    }
    const drawCount = Math.min(requested, remaining);

    const filter = ctx.args.slice(1).join(' ').trim();
    const types = discotecaTypes(filter);
    let where: BatchWhere = types ? { types } : 'favorites';
    if (filter && !types) {
      // Focus mode: draw only within this category; no favorites needed, but still prioritized if present.
      const outcome = await resolveCategoryByIdOrName(filter, ctx.locale);
      if (!outcome.ok) {
        await (outcome.message ? reply(ctx, outcome.message) : replyUsage(ctx, GirarAutoCommand.info));
        return;
      }
      where = { categoryId: (outcome.value as { id: number }).id };
    }

    const plan = await planBatch(user.id, where);
    if (plan.state !== 'ok') {
      await reply(ctx, plan.state === 'over' ? fill(t.girar.event.overBatch, { emoji: plan.emoji, name: escapeMarkdown(plan.name) })
        : plan.state === 'unavailable' ? t.girar.categoryUnavailable
        : `${plan.state === 'noFavorites' ? t.girar.noFavorites : t.girar.favoritesUnavailable} ${EMOJI.goal}`);
      return;
    }

    const claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'batch' });
    if (!claimed) {
      await reply(ctx, t.common.alreadyDrawing);
      return;
    }

    try {
      const result = await runBatch(user, drawCount, plan);
      await sendBulkDraws(ctx, 'girarauto', user.id, result, { splitFavorites: true });
    } finally {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
    }
  }

  @Page({ name: 'girarauto', restricted: true })
  static async girarautoPage(runId: string, page: number) {
    return bulkDrawPage(runId, page);
  }
}
