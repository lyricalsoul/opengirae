<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { Combobox } from 'bits-ui';
	import { debounced } from '#lib/debounced.svelte.ts';
	import Modal from '#lib/components/Modal.svelte';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

	type Collection = { id: number; name: string; appearsInId: number | null; appearsInName: string | null };
	let { collection, onclose }: { collection: Collection; onclose: () => void } = $props();

	// svelte-ignore state_referenced_locally -- the dialog is mounted again each time it opens
	let chosen = $state(collection.appearsInId ? String(collection.appearsInId) : '');
	let query = $state('');
	const search = debounced(() => query);
	let results = $state<{ id: number; name: string; categoryEmoji: string }[]>([]);
	let open = $state(false);
	let busy = $state(false);

	$effect(() => {
		const q = search.current;
		if (!q) return void (results = []);
		trpc()
			.categories.searchSubcategories.query({ query: q, limit: 20 })
			.then((rows) => {
				if (q === search.current) results = rows.filter((r) => !r.isEvent);
			})
			.catch(() => toast.error('Não foi possível buscar as coleções'));
	});

	async function save(appearsInId: number | null) {
		busy = true;
		try {
			if (!(await trpc().events.link.mutate({ id: collection.id, appearsInId }))) {
				toast.error('Não foi possível usar essa coleção');
				return;
			}
			await refreshAll();
			onclose();
		} catch {
			toast.error('Não foi possível salvar');
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open={() => true, (open) => !open && onclose()} title={collection.name}>
	<p class="text-ink-dim mb-3 text-sm">Os cards desta coleção do evento aparecerão no /clc da coleção escolhida.</p>
	<label class="text-ink-dim text-xs" for="link-collection">Coleção</label>
	<Combobox.Root type="single" bind:open bind:value={chosen} inputValue={collection.appearsInName ?? ''} items={results.map((r) => ({ value: String(r.id), label: r.name }))}>
		<Combobox.Input id="link-collection" class="field mt-1" placeholder="Buscar coleção…" oninput={(e) => { query = e.currentTarget.value; chosen = ''; open = true; }} />
		<Combobox.Portal>
			<Combobox.Content class="menu-content max-h-60 overflow-y-auto" sideOffset={4}>
				{#each results as r (r.id)}
					<Combobox.Item value={String(r.id)} label={r.name} class="menu-item">{r.categoryEmoji} {r.name} <span class="text-ink-dim">{r.id}</span></Combobox.Item>
				{:else}
					<p class="text-ink-dim px-3 py-2 text-xs">{query ? 'Nenhuma coleção com esse nome' : 'Digite para buscar'}</p>
				{/each}
			</Combobox.Content>
		</Combobox.Portal>
	</Combobox.Root>
	{#snippet footer()}
		<div class="flex justify-end gap-2">
			<button class="btn btn-ghost" disabled={busy} onclick={() => save(null)}>Sem coleção</button>
			<button class="btn btn-ghost" onclick={onclose}>Cancelar</button>
			<button class="btn btn-default disabled:opacity-50" disabled={busy || !chosen} onclick={() => save(Number(chosen))}>Salvar</button>
		</div>
	{/snippet}
</Modal>
