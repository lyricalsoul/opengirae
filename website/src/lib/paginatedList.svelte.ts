export function createPaginatedList<T, R extends { rows: T[]; total: number }>(
	fetcher: (offset: number) => Promise<R>,
	key: (item: T) => number,
	onResult?: (result: R) => void,
) {
	let items = $state<T[]>([]);
	let total = $state(0);
	let offset = $state(0);
	let loading = $state(false);

	let resetLoading = $state(false);
	let error = $state<unknown>(null);
	let requestId = 0;

	async function load(reset: boolean) {
		if (!reset && loading) return;
		const id = ++requestId;
		loading = true;
		if (reset) resetLoading = true;
		const nextOffset = reset ? 0 : offset;
		error = null;
		try {
			const result = await fetcher(nextOffset);
			if (id !== requestId) return;
			if (reset) {
				items = result.rows;
			} else {
				// new rows on the server push old ones to the next page, and a repeated key crashes the {#each}
				const seen = new Set(items.map(key));
				items = [...items, ...result.rows.filter((row) => !seen.has(key(row)))];
			}
			offset = nextOffset + result.rows.length;
			// an empty page is the end, whatever the count says
			total = result.rows.length ? result.total : offset;
			onResult?.(result);
		} catch (e) {
			// without this a failed fetch left the spinner (or the "loading more" sentinel) up forever
			if (id === requestId) error = e;
		} finally {
			if (id === requestId) {
				loading = false;
				resetLoading = false;
			}
		}
	}

	return {
		get items() { return items; },
		set items(value: T[]) {
			// a row removed here is gone from the server's pages too
			offset += value.length - items.length;
			items = value;
		},
		get total() { return total; },
		set total(value: number) { total = value; },
		get hasMore() { return !error && offset < total; },
		get loading() { return loading; },
		get resetLoading() { return resetLoading; },
		get error() { return error; },
		reset: () => load(true),
		loadMore: () => load(false),
		retry: () => load(items.length === 0),
	};
}
