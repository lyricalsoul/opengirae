// what each browser says about itself. the server asks for exactly these, see signals.ts
function traits(): Record<string, string> {
	const { languages, hardwareConcurrency, maxTouchPoints, platform } = navigator;
	const memory = (navigator as { deviceMemory?: number }).deviceMemory;
	// turning the phone doesn't make it another one
	const sides = [screen.width, screen.height].sort((a, b) => a - b);
	const values = {
		zone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
		languages: (languages ?? []).join(','),
		screen: [...sides, screen.colorDepth].join('x'),
		cores: String(hardwareConcurrency ?? ''),
		memory: String(memory ?? ''),
		touch: String(maxTouchPoints ?? ''),
		platform: platform ?? ''
	};
	return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.slice(0, 120)]));
}

export type FirstCard = { id: number; name: string; imageUrl: string | null; rarity: string };
export type Me = { name: string; handle: string | null; face: string | null };
export type Answer =
	| { state: 'drawn'; card?: FirstCard }
	| { state: 'pending' | 'rejected'; name?: string; handle?: string | null; email?: string; card?: FirstCard }
	| { state: 'wrong'; left: number }
	| { state: 'in'; card?: FirstCard; me?: Me }
	| { state: 'taken'; others: string[] }
	| { state: 'free' | 'bad_handle' | 'too_young' }
	| { state: 'sent' | 'new' | 'signed_out' | 'closed' | 'none' | 'invalid' }
	| { state: 'bad_email' | 'wait' | 'limit' | 'not_sent' | 'gone' | 'bad_name' | 'exists' | 'unverified' | 'failed' };

export async function sendPhoto(photo: Blob): Promise<'saved' | 'limit' | 'failed'> {
	try {
		const res = await fetch('/api/player/photo', { method: 'POST', body: photo, signal: AbortSignal.timeout(30_000) });
		return res.ok ? 'saved' : res.status === 429 ? 'limit' : 'failed';
	} catch {
		return 'failed';
	}
}

// never throws: what goes wrong on the way is one more answer
export async function ask(what: 'card' | 'code' | 'verify' | 'handle' | 'signup' | 'status' | 'leave', body: object = {}): Promise<Answer> {
	try {
		const res = await fetch(`/api/player/web/${what}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ...body, browser: traits() }),
			signal: AbortSignal.timeout(20_000)
		});
		const answer: unknown = await res.json();
		return typeof answer === 'object' && answer !== null && 'state' in answer ? (answer as Answer) : { state: 'failed' };
	} catch (e) {
		console.log('[account] no answer', e);
		return { state: 'failed' };
	}
}
