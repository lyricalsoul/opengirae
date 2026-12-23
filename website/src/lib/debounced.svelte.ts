// call it while a component is being set up: it follows `get`, `ms` after the last change
export function debounced<T>(get: () => T, ms = 300) {
	let current = $state.raw(get());
	$effect(() => {
		const next = get();
		const timer = setTimeout(() => (current = next), ms);
		return () => clearTimeout(timer);
	});
	return { get current() { return current; } };
}
