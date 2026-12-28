// picking items in a list to discard them, and how many of each
export function createSelection() {
	let on = $state(false);
	let ids = $state(new Set<number>());
	let quantities = $state<Record<number, number>>({});

	return {
		get on() { return on; },
		get ids() { return ids; },
		get quantities() { return quantities; },
		set(next: boolean) {
			on = next;
			ids = new Set();
			quantities = {};
		},
		toggle(id: number) {
			const next = new Set(ids);
			if (next.delete(id)) {
				const { [id]: _removed, ...rest } = quantities;
				quantities = rest;
			} else {
				next.add(id);
				quantities = { ...quantities, [id]: 1 };
			}
			ids = next;
		},
		setQuantity(id: number, quantity: number) {
			quantities = { ...quantities, [id]: quantity };
		},
	};
}
