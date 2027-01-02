// what something was about, without what anyone wrote: only its numbers, like the id of a message or of a card
export function ids(from: unknown): Record<string, string> {
	if (!from || typeof from !== 'object') return {};
	const isNumber = (value: unknown) => /^\d{1,15}$/.test(String(value)) && typeof value !== 'object';
	return Object.fromEntries(
		Object.entries(from)
			.map(([name, value]) => [name, [value].flat().slice(0, 20)] as const)
			.filter(([, values]) => values.length && values.every(isNumber))
			.map(([name, values]) => [name, values.join(', ')]),
	);
}
