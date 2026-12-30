import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { MONTHLY_STREAK_DRAWS } from '@girae/database/constants'
import { collectDaily } from '@girae/database/daily'
import type { IncomingCommand } from '@girae/common/commands/types'
import { fill } from '@girae/i18n'
import { repliesIn, type Replies } from '@girae/common/replies'
import { commandText } from '../../services/commandText'

function alreadyCollectedText({ t, pick }: Replies): string {
  const now = new Date();
  const nextMidnight = new Date(now);
  nextMidnight.setUTCHours(3, 0, 0, 0);

  if (now.getUTCHours() >= 3) {
    nextMidnight.setUTCDate(nextMidnight.getUTCDate() + 1);
  }

  const diffMs = nextMidnight.getTime() - now.getTime();
  const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  return fill(t.daily.alreadyCollected, {
    hours: fill(pick(t.daily.hours, diffHrs), { count: diffHrs }),
    minutes: fill(pick(t.daily.minutes, diffMins), { count: diffMins }),
  });
}

export default class DailyCommand extends Command {
  static override info = {
    name: 'daily',
    ...commandText('daily'),
    aliases: ['reward', 'recompensa', 'diario']
  }

  static override async execute(ctx: IncomingCommand) {
    const user = await UsersDB.getUserByPlatformAccount(ctx.message.platform, ctx.message.author.id)
    if (!user) return

    const say = repliesIn(ctx.locale)
    const { t, num, pick } = say
    const reward = await collectDaily(user)
    if (!reward) {
      await reply(ctx, alreadyCollectedText(say))
      return
    }

    const { streak, coins } = reward
    const bonus = reward.monthly ? `${fill(t.daily.monthly, { draws: MONTHLY_STREAK_DRAWS })}\n\n` : reward.weekly ? `${t.daily.weekly}\n\n` : ''
    const days = (count: number) => fill(pick(t.daily.days, count), { count })
    await reply(ctx, `${fill(t.daily.got, { coins: num(coins) })}\n\n${bonus}${fill(t.daily.nextBonus, { days: days(7 - (streak % 7)) })}\n${fill(t.daily.streak, { days: days(streak) })}`)
  }
}
