import { computeMinimumBid, type MinimumBidInput } from '@girae/database/auctionRules';
import { t } from './app/texts';

// dates arrive as ISO strings over the wire even though AuctionsDB's own types say Date.
export type AuctionListItem = {
	auction: { id: number; startingBid: number; currentBid: number | null; expiresAt: string; status?: string };
	cardName: string;
	cardImageUrl: string | null;
	rarityEmoji: string;
};

export const statusLabel = (status: string): string => (t.auctions.status as Record<string, string>)[status] ?? status;

export function formatTimeLeft(expiresAt: string, now: number): string {
	const ms = new Date(expiresAt).getTime() - now;
	if (ms <= 0) return t.auctions.ending;
	const totalSeconds = Math.floor(ms / 1000);
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	if (hours > 0) return `${hours}h ${minutes}min`;
	return `${minutes}min ${String(totalSeconds % 60).padStart(2, '0')}s`;
}

// the same function placeBid enforces, fed the wire shape (expiresAt as a string).
export function minimumBidFor(auction: Omit<MinimumBidInput, 'expiresAt'> & { expiresAt: string }, nowMs: number): number {
	return computeMinimumBid({ ...auction, expiresAt: new Date(auction.expiresAt) }, new Date(nowMs));
}
