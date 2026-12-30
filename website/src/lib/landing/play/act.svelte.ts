import { invalidateAll } from '$app/navigation';

// one change at a time. the page is read again after each, so it always shows what the server has
export function changes(failed: () => string) {
	let busy = $state(false);
	let said = $state('');
	return {
		get busy() { return busy; },
		get said() { return said; },
		// what `work` returns is what gets said
		async run(work: () => Promise<string | void>) {
			if (busy) return;
			busy = true;
			said = '';
			try {
				said = (await work()) ?? '';
				await invalidateAll();
			} catch {
				said = failed();
			} finally {
				busy = false;
			}
		},
	};
}
