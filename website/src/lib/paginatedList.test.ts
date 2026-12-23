import { test, expect } from 'bun:test';

// bun doesn't compile runes, and this helper only needs $state to hand its value back
(globalThis as any).$state = <T>(value: T) => value;
const { createPaginatedList } = await import('./paginatedList.svelte');

type Row = { id: number };
const row = (id: number): Row => ({ id });

function listOver(source: { rows: Row[]; fail?: boolean }, pageSize = 2) {
	const offsets: number[] = [];
	const list = createPaginatedList<Row, { rows: Row[]; total: number }>(
		async (offset) => {
			offsets.push(offset);
			if (source.fail) throw new Error('offline');
			return { rows: source.rows.slice(offset, offset + pageSize), total: source.rows.length };
		},
		(r) => r.id,
	);
	return { list, offsets };
}

test('a row that moved to the next page is not listed twice', async () => {
	const source = { rows: [1, 2, 3, 4].map(row) };
	const { list } = listOver(source);
	await list.reset();
	source.rows = [9, 1, 2, 3, 4].map(row);
	while (list.hasMore) await list.loadMore();
	expect(list.items.map((r) => r.id)).toEqual([1, 2, 3, 4]);
});

test('a row removed from the list does not make the next page skip one', async () => {
	const source = { rows: [1, 2, 3, 4].map(row) };
	const { list } = listOver(source);
	await list.reset();
	source.rows = [2, 3, 4].map(row);
	list.items = list.items.filter((r) => r.id !== 1);
	await list.loadMore();
	expect(list.items.map((r) => r.id)).toEqual([2, 3, 4]);
});

test('stops asking after an empty page or an error, until it is retried', async () => {
	const source: { rows: Row[]; fail?: boolean } = { rows: [1, 2, 3].map(row) };
	const { list } = listOver(source);
	await list.reset();
	source.fail = true;
	await list.loadMore();
	expect(list.hasMore).toBe(false);
	source.fail = false;
	await list.retry();
	expect(list.items.map((r) => r.id)).toEqual([1, 2, 3]);
	expect(list.hasMore).toBe(false);

	const empty = createPaginatedList<Row, { rows: Row[]; total: number }>(async (offset) => ({ rows: offset ? [] : [row(1)], total: 5 }), (r) => r.id);
	await empty.reset();
	await empty.loadMore();
	expect(empty.hasMore).toBe(false);
});
