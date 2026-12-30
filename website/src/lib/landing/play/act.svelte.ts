import { invalidateAll } from '$app/navigation';

// false when it didn't work
export async function signOut(to: string, everywhere = false) {
	const res = await fetch(`/api/player/logout${everywhere ? '?everywhere' : ''}`, { method: 'POST' }).catch(() => null);
	if (res?.ok) location.assign(to);
	return !!res?.ok;
}

// one change at a time. the page is read again after each, so it always shows what the server has
export function changes(failed: () => string) {
	let busy = $state(false);
	let said = $state('');
	return {
		get busy() { return busy; },
		get said() { return said; },
		hush() { said = ''; },
		// what `work` returns is what gets said. `done` runs once the page has the new state
		async run(work: () => Promise<string | void>, done?: () => void) {
			if (busy) return;
			busy = true;
			said = '';
			try {
				said = (await work()) ?? '';
				await invalidateAll();
				done?.();
			} catch {
				said = failed();
			} finally {
				busy = false;
			}
		},
	};
}
