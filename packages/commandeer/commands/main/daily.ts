import { Command } from '@girae/common/commands'
import { reply } from '@girae/common/dbos/messaging'
import { UsersDB } from '@girae/database/users'
import { MONTHLY_STREAK_DRAWS } from '@girae/database/constants'
import { EconomyDB } from '@girae/database/economy'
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
    const alreadyCollected = () => reply(ctx, alreadyCollectedText(say))
    if (user.hasGottenDaily) {
      await alreadyCollected()
      return
    }

    const streak = user.dailyStreak + 1
    let added = 100
    let extraDraws = 0
    let weeklyBonus = ''

    if (streak % 7 === 0) {
      weeklyBonus = `${t.daily.weekly}\n\n`
      added += 100
    }

    if (streak % 30 === 0) {
      extraDraws = MONTHLY_STREAK_DRAWS
      added += 400
      weeklyBonus = `${fill(t.daily.monthly, { draws: MONTHLY_STREAK_DRAWS })}\n\n`
    }

    added = added * 2
    added = await EconomyDB.applyIncomeInflation(added)
    const daysToNextBonus = 7 - (streak % 7)

    if (!(await UsersDB.claimDaily(user.id, { streak, coins: added, extraDraws }))) {
      await alreadyCollected()
      return
    }

    const days = (count: number) => fill(pick(t.daily.days, count), { count })
    await reply(ctx, `${fill(t.daily.got, { coins: num(added) })}\n\n${weeklyBonus}${fill(t.daily.nextBonus, { days: days(daysToNextBonus) })}\n${fill(t.daily.streak, { days: days(streak) })}`)
  }
}
