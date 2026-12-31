// pure auction rules with no db imports, so the mini app's browser bundle can import them too (the site used to keep its own copy of this math, which drifted from placeBid once already).

export const AUCTION_DURATION_MS = 24 * 60 * 60 * 1000;
export const CAP_MULTIPLIER = 3;
export const MAX_AUCTIONS_PER_DAY = 3;
export const RELIST_COOLDOWN_MS = 30 * 60 * 1000;
export const ANTI_SNIPE_EXTENSION_MS = 2 * 60 * 1000;
export const ANTI_SNIPE_WINDOW_MS = 2 * 60 * 1000; // last 2min of the current expiresAt

export type MinimumBidInput = {
  currentBid: number | null;
  startingBid: number;
  bidIncrement: number;
  overtimeIncrement: number;
  capPrice: number;
  expiresAt: Date;
};

// shared by /lance, placeBid and the site's "lance mínimo" button, so all three suggest exactly what placeBid will accept.
export function computeMinimumBid(auction: MinimumBidInput, now: Date = new Date()): number {
  const inOvertime = auction.expiresAt.getTime() - now.getTime() < ANTI_SNIPE_WINDOW_MS;
  if (auction.currentBid === null) return auction.startingBid;
  // clamped to the cap: a raise step that overshoots it would otherwise make the cap itself unbiddable
  return Math.min(auction.currentBid + (inOvertime ? auction.overtimeIncrement : auction.bidIncrement), auction.capPrice);
}

// the same in every language. the last minutes have seconds, because each bid then gives two more
export function timeLeft(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}min`;
  return minutes >= 5 ? `${minutes}min` : `${minutes}min ${String(seconds % 60).padStart(2, '0')}s`;
}
