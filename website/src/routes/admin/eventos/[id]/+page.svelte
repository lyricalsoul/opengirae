<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { eventState } from '@girae/database/eventRules';
	import CollectionLinkDialog from '#lib/components/CollectionLinkDialog.svelte';
	import EventBadge from '#lib/components/EventBadge.svelte';
	import EventDialog from '#lib/components/EventDialog.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { bgImage } from '#lib/css.ts';
	import { dayAndTime } from '#lib/eventDates.ts';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

	let { data } = $props();
	const event = $derived(data.event);
	const status = $derived(eventState(event));
	const cardCount = $derived(event.collections.reduce((sum, c) => sum + c.cardCount, 0));

	let dialog = $state<'edit' | 'bringBack' | 'end' | null>(null);
	let linking = $state<(typeof data.event.collections)[number] | null>(null);
	let busy = $state(false);
	const close = () => (dialog = null);

	async function end() {
		busy = true;
		try {
			if (await trpc().events.end.mutate({ id: event.id })) toast.success('Evento encerrado');
			else toast.error('Este evento já não está ativo');
			await refreshAll();
			close();
		} catch {
			toast.error('Não foi possível encerrar o evento');
		} finally {
			busy = false;
		}
	}
</script>

<div class="mb-3 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-ink text-2xl font-bold">{event.emoji} {event.name}</h1>
	<div class="flex gap-2">
		<button class="btn btn-default" onclick={() => (dialog = 'edit')}>Editar</button>
		{#if status === 'active'}
			<button class="btn btn-danger" onclick={() => (dialog = 'end')}>Encerrar agora</button>
		{:else if status === 'ended'}
			<button class="btn btn-default" onclick={() => (dialog = 'bringBack')}>Trazer de volta</button>
		{/if}
	</div>
</div>
<p class="text-ink-dim mb-4 flex items-center gap-2 text-sm">
	<EventBadge {event} />
	{dayAndTime(event.eventStartsAt!)} até {dayAndTime(event.eventEndsAt!)}
</p>

{#if event.collections.length === 0}
	<p class="text-ink-dim text-sm">Ainda não há cartas neste evento. Adicione com /addcard, usando {event.name} como categoria.</p>
{:else}
	<div class="border-line bg-panel overflow-x-auto rounded-2xl border">
		<table class="w-full text-left text-sm whitespace-nowrap">
			<thead class="text-ink-dim border-line border-b">
				<tr>
					<th class="p-3">Coleção</th>
					<th class="p-3" colspan="2">Cartas</th>
					<th class="p-3">Aparece no /clc de</th>
					<th class="p-3"></th>
				</tr>
			</thead>
			<tbody>
				{#each event.collections as collection (collection.id)}
					<tr class="border-line text-ink border-b last:border-0">
						<td class="p-3"><b class="font-semibold">{collection.name}</b> <span class="text-ink-dim">{collection.id}</span></td>
						<td class="p-3">
							<div class="flex gap-1.5">
								{#each collection.images as image, i (i)}
									<div class="bg-bg-soft h-11 w-8 rounded-md bg-cover bg-center" style={bgImage(image)}></div>
								{/each}
							</div>
						</td>
						<td class="p-3">{collection.cardCount}</td>
						<td class="p-3">
							{#if collection.appearsInId}{collection.appearsInName} <span class="text-ink-dim">{collection.appearsInId}</span>
							{:else}<span class="text-ink-dim">Nenhuma</span>{/if}
						</td>
						<td class="p-3"><button class="btn btn-ghost text-xs" onclick={() => (linking = collection)}>{collection.appearsInId ? 'Trocar' : 'Escolher'}</button></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if dialog === 'edit' || dialog === 'bringBack'}
	<EventDialog {event} bringBack={dialog === 'bringBack' ? { cardCount } : undefined} onclose={close} onsaved={refreshAll} />
{/if}

{#if linking}
	<CollectionLinkDialog collection={linking} onclose={() => (linking = null)} />
{/if}

<Modal bind:open={() => dialog === 'end', (open) => !open && close()} title="Encerrar {event.name}?">
	<p class="text-ink-dim text-sm">O evento sairá do /girar agora. Os jogadores continuarão com os cards que ganharam.</p>
	{#snippet footer()}
		<div class="flex justify-end gap-2">
			<button class="btn btn-ghost" onclick={close}>Cancelar</button>
			<button class="btn btn-danger" disabled={busy} onclick={end}>Encerrar</button>
		</div>
	{/snippet}
</Modal>
