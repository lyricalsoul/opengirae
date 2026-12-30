// where a link can open the app: a tab, or an id the page reads (trocas, troca_12, pastas, a player's or an auction's number).
// the server and the browser both use it, so it imports nothing

const LINKED_TABS = ['cards', 'colecoes', 'loja', 'leilao', 'inventario'];
const LINKED_ID = /^(trocas|pastas|troca_\d{1,9}|\d{1,10})$/;

// what of a query names a screen. anything else is dropped, so a link can't carry more through sign-in
export function screenQuery(params: Pick<URLSearchParams, 'get'>): URLSearchParams {
	const kept = new URLSearchParams();
	const tab = params.get('tab');
	const id = params.get('id');
	if (tab && LINKED_TABS.includes(tab)) kept.set('tab', tab);
	if (id && LINKED_ID.test(id)) kept.set('id', id);
	return kept;
}

// discord carries one value, `custom_id`
export const screenFromLink = (value: string | null | undefined): URLSearchParams =>
	screenQuery(new URLSearchParams(!value ? '' : LINKED_TABS.includes(value) ? { tab: value } : { id: value }));
