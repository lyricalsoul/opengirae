import { Command, Page } from '@girae/common/commands'
import { reply, pageNavRow } from '@girae/common/dbos/messaging'
import { CardsDB } from '@girae/database/cards'
import { UsersDB } from '@girae/database/users'
import { EconomyDB } from '@girae/database/economy'
import { GachaLogic } from '@girae/database/gacha'
import type { IncomingCommand } from '@girae/common/commands/types'
import { EMOJI } from '../../constants'
import { outOfDrawsMessage } from '../../services/gacha/outOfDraws'
import { claimGirar, releaseGirar } from '../../services/gacha/girarClaim'
import { buildBulkDrawSummary, renderBulkDrawSummaryPage, cacheBulkDrawSummary, completionLines, loadBulkDrawSummary } from '../../services/gacha/bulkDrawSummary'
import { resolveCategoryByIdOrName } from '../../services/commandArguments'
import { emitCardsNew } from '../../loaders/hooks'
import { repliesIn } from '@girae/common/replies'
import { replyUsage, commandText } from '../../services/commandText'

export function parseQuantity(raw: string | undefined, remaining: number): number | null {
  if (!raw) return null
  const normalized = raw.toLowerCase()
  if (normalized === '*' || normalized === 'all' || normalized === 'tudo') return remaining
  const n = parseInt(raw, 10)
  return (isNaN(n) || n <= 0) ? null : n
}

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
      await reply(ctx, outOfDrawsMessage(say));
      return;
    }

    const requested = parseQuantity(ctx.args[0], remaining);
    if (requested === null) {
      await replyUsage(ctx, GirarAutoCommand.info);
      return;
    }
    const drawCount = Math.min(requested, remaining);

    const goals = await CardsDB.getGoalSubcategoryIdsForUser(user.id);

    let goalCategoryIds: number[];
    let favoriteSubcategoryIds: Set<number>;

    const categoryFilterArg = ctx.args.slice(1).join(' ').trim();
    if (categoryFilterArg) {
      // Focus mode: draw only within this category; no favorites needed, but still prioritized if present.
      const outcome = await resolveCategoryByIdOrName(categoryFilterArg, ctx.locale);
      if (!outcome.ok) {
        await (outcome.message ? reply(ctx, outcome.message) : replyUsage(ctx, GirarAutoCommand.info));
        return;
      }
      const category = outcome.value as { id: number; isHidden: boolean };
      if (category.isHidden) {
        await reply(ctx, t.girar.categoryUnavailable);
        return;
      }
      goalCategoryIds = [category.id];
      favoriteSubcategoryIds = new Set(goals.filter(g => g.categoryId === category.id).map(g => g.subcategoryId));
    } else {
      if (goals.length === 0) {
        await reply(ctx, `${t.girar.noFavorites} ${EMOJI.goal}`);
        return;
      }

      const categories = await CardsDB.getCategories();
      const categoriesById = new Map(categories.map(c => [c.id, c]));
      goalCategoryIds = [...new Set(goals.map(g => g.categoryId))].filter(id => !categoriesById.get(id)?.isHidden);
      if (goalCategoryIds.length === 0) {
        await reply(ctx, `${t.girar.favoritesUnavailable} ${EMOJI.goal}`);
        return;
      }
      favoriteSubcategoryIds = new Set(goals.map(g => g.subcategoryId));
    }

    const categoryOrder = Array.from({ length: drawCount }, (_, i) => goalCategoryIds[i % goalCategoryIds.length]!);

    const claimed = await claimGirar(authorId, chatId, { workflowID: ctx.workflowIDToBeAssigned, kind: 'batch' });
    if (!claimed) {
      await reply(ctx, t.common.alreadyDrawing);
      return;
    }

    try {
      const incomeInflationRate = await EconomyDB.getIncomeInflationRate();
      const { draws, countsByCard } = await GachaLogic.runBulkDraws(user.id, categoryOrder, user.luckModifier, incomeInflationRate, favoriteSubcategoryIds);
      const summary = await buildBulkDrawSummary(draws, say, { splitFavorites: true });

      if (draws.length === 0) {
        await reply(ctx, summary.header);
        return;
      }

      const runId = ctx.workflowIDToBeAssigned;
      await cacheBulkDrawSummary(runId, summary);

      const completed = completionLines(say, countsByCard.flatMap(c => c.completedSubcategories ?? []));

      const firstPage = renderBulkDrawSummaryPage(summary, 0);
      const navRow = pageNavRow('girarauto', runId, 0, firstPage.hasNext, firstPage.totalPages);
      await reply(ctx, {
        content: completed ? `${firstPage.content}\n\n${completed}` : firstPage.content,
        photoUrl: firstPage.photoUrl,
        buttonRows: navRow.length ? [navRow] : undefined,
      });

      await emitCardsNew(user.id, authorId, ctx.message.author.name, ctx.message.platform, countsByCard);
    } finally {
      await releaseGirar(authorId, chatId, ctx.workflowIDToBeAssigned);
    }
  }

  @Page({ name: 'girarauto', restricted: true })
  static async girarautoPage(runId: string, page: number) {
    const summary = await loadBulkDrawSummary(runId);
    if (!summary) return null;
    return renderBulkDrawSummaryPage(summary, page);
  }
}
