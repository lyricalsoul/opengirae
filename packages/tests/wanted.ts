import { db } from "@girae/database/index";
import { WANTED_REWARD } from "@girae/database/constants";
import { AllocationId, economy, treasuryAllocations } from "@girae/database/schemas/economy";
import { wantedCards } from "@girae/database/schemas/wanted";
import { eq } from "drizzle-orm";
import type { TestFixtures } from "./fixtures";

const portion = eq(treasuryAllocations.allocationId, AllocationId.PROCURASE);

// the treasury and its portions are shared rows, so whoever changes them puts them back
export async function seedWantedFunds(fx: TestFixtures, balance: number) {
  const [state] = await db.select().from(economy);
  const [before] = await db.select().from(treasuryAllocations).where(portion);
  fx.onCleanup(async () => {
    await db.update(economy).set({ treasuryBalance: state!.treasuryBalance, lastSyncedTreasuryBalance: state!.lastSyncedTreasuryBalance });
    await db.update(treasuryAllocations).set({ balance: before!.balance }).where(portion);
  });
  await setWantedFunds(balance);
}

export const setWantedFunds = async (balance: number) => { await db.update(treasuryAllocations).set({ balance }).where(portion); };

export async function seedWanted(fx: TestFixtures, cardId: number, { startsAt = new Date(Date.now() - 1000), endsAt = new Date(Date.now() + 4.5 * 24 * 60 * 60 * 1000) } = {}) {
  const [wanted] = await db.insert(wantedCards).values({ cardId, reward: WANTED_REWARD, startsAt, endsAt }).returning();
  fx.onCleanup(async () => { await db.delete(wantedCards).where(eq(wantedCards.id, wanted!.id)); });
  return wanted!;
}
