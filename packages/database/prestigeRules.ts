import { DRAWS_PER_HOUR } from "./constants";

// what ascending pays and what it buys, with no db imports, so the website can use it too
export const POINTS_FOR_FIRST = 35_000;
export const ASCENSION_WAIT_DAYS = 30;
export const ASCENSION_ANSWER_HOURS = 24;
export const EDGY_PRICE = 5;

// the square root is what keeps the biggest collections from buying the whole shop at once
export const prestigeFor = (points: number) => Math.floor(Math.sqrt(points / POINTS_FOR_FIRST));
export const pointsFor = (prestige: number) => prestige ** 2 * POINTS_FOR_FIRST;

// levels: draws an hour, draws stored, and for the rest how many times heavier it weighs in a draw
export const UPGRADES = {
  drawRate: { price: 8, levels: [1, 2, 3] },
  drawLimit: { price: 4, levels: [6, 12, 18] },
  legendary: { price: 10, levels: [1.15, 1.3, 1.45] },
  rare: { price: 5, levels: [1.1, 1.2, 1.3] },
  boost: { price: 3, levels: [3, 5, 8] },
} as const;
export type UpgradeId = keyof typeof UPGRADES;
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

// of the level after this one. undefined at the last
export const upgradePrice = (id: UpgradeId, level: number): number | undefined =>
  level < UPGRADES[id].levels.length ? UPGRADES[id].price * (level + 1) : undefined;

// the ones that add start from 0, and the ones that multiply from 1
export const upgradeEffect = (id: UpgradeId, level: number): number =>
  UPGRADES[id].levels[level - 1] ?? (id === 'drawRate' || id === 'drawLimit' ? 0 : 1);

export type UpgradeLevels = Record<UpgradeId, number>;

// what the player reads: draws an hour, draws stored, how many percent more, how many times more
export function shownEffect(id: UpgradeId, level: number, player: { maxDraws: number; levels: Pick<UpgradeLevels, 'drawLimit'> }): number {
  const effect = upgradeEffect(id, level);
  if (id === 'drawRate') return DRAWS_PER_HOUR + effect;
  if (id === 'drawLimit') return player.maxDraws - upgradeEffect(id, player.levels.drawLimit) + effect;
  return id === 'boost' ? effect : Math.round((effect - 1) * 100);
}
