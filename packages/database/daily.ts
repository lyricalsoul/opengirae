import { MONTHLY_STREAK_DRAWS } from "./constants";
import { EconomyDB } from "./economy";
import { UsersDB } from "./users";

export interface DailyReward { streak: number; coins: number; extraDraws: number; weekly: boolean; monthly: boolean }

// what the next /daily pays, for the bot and for the site
export async function nextDaily({ dailyStreak }: { dailyStreak: number }): Promise<DailyReward> {
  const streak = dailyStreak + 1;
  const weekly = streak % 7 === 0;
  const monthly = streak % 30 === 0;
  const coins = (100 + (weekly ? 100 : 0) + (monthly ? 400 : 0)) * 2;
  return { streak, coins: await EconomyDB.applyIncomeInflation(coins), extraDraws: monthly ? MONTHLY_STREAK_DRAWS : 0, weekly, monthly };
}

// null: already collected today
export async function collectDaily(user: { id: number; dailyStreak: number; hasGottenDaily: boolean }): Promise<DailyReward | null> {
  if (user.hasGottenDaily) return null;
  const reward = await nextDaily(user);
  return (await UsersDB.claimDaily(user.id, reward)) ? reward : null;
}
