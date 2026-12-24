// pure trade market rules with no db imports, shared by the server and the mini app's browser bundle
import { MAX_ITEMS_PER_TRADE_SIDE } from "./constants";

export const MAX_OPEN_LISTINGS = 5;
export const LISTING_DAYS = 14;
export const MAX_LISTING_OPTIONS = 3;
export const MAX_COPIES_PER_ITEM = 10;
export const OFFER_DAYS = 3;
export const MAX_WAITING_OFFERS = 20;
export const MAX_WAITING_OFFERS_TO_ONE = 3;
// counts the ones taken back too, since each one can send a message
export const MAX_OFFERS_TO_ONE_PER_DAY = 10;
export const MATCHES_PER_CHECK = 3;
export const MATCH_MESSAGES_PER_DAY = 5;

// exactly one of the two ids. they overlap, so an id alone never says what it is
export type TradeItem = { cardId: number | null; entryId: number | null; count: number };
// weight is the rarity's, and the lower it is the rarer
export type RankedItem = TradeItem & { weight: number };
export type SideProblem = 'empty' | 'too_many' | 'bad_count' | 'repeated';

export const itemKey = (item: Pick<TradeItem, 'cardId' | 'entryId'>) => item.cardId !== null ? `c${item.cardId}` : `e${item.entryId}`;

export function sideProblem(items: TradeItem[]): SideProblem | null {
  if (items.length === 0) return 'empty';
  if (items.length > MAX_ITEMS_PER_TRADE_SIDE) return 'too_many';
  if (items.some(i => !Number.isInteger(i.count) || i.count < 1 || i.count > MAX_COPIES_PER_ITEM)) return 'bad_count';
  return new Set(items.map(itemKey)).size < items.length ? 'repeated' : null;
}

const signature = (items: TradeItem[]) => items.map(i => `${itemKey(i)}x${i.count}`).sort().join();
export const sameItems = (a: TradeItem[], b: TradeItem[]) => signature(a) === signature(b);

const weights = (items: RankedItem[]) => items.flatMap(i => Array<number>(i.count).fill(i.weight)).sort((a, b) => a - b);

// the answer and the items for it that are closest in rarity, null when nothing fits. one wanted item for each copy given
export function pairUp(answers: RankedItem[][], wanted: RankedItem[]): { given: RankedItem[]; picked: RankedItem[] } | null {
  const byRarity = [...wanted].sort((a, b) => a.weight - b.weight);
  let best: { given: RankedItem[]; picked: RankedItem[]; gap: number } | null = null;
  for (const given of answers) {
    const givenKeys = new Set(given.map(itemKey));
    const left = byRarity.filter(w => !givenKeys.has(itemKey(w)));
    const picked: RankedItem[] = [];
    let gap = 0;
    // the most common copy has the fewest items that fit, so it chooses first
    for (const weight of weights(given).reverse()) {
      const at = left.findIndex(w => w.weight >= weight);
      if (at === -1) break;
      gap += left[at]!.weight - weight;
      picked.push(...left.splice(at, 1));
    }
    if (picked.length < weights(given).length || sideProblem(picked) || (best && best.gap <= gap)) continue;
    best = { given, picked, gap };
    if (gap === 0) break;
  }
  return best;
}
