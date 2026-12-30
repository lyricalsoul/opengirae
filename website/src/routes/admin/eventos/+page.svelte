<script lang="ts">
	import { goto } from '$app/navigation';
	import EventBadge from '#lib/components/EventBadge.svelte';
	import EventDialog from '#lib/components/EventDialog.svelte';
	import { shortDate } from '#lib/eventDates.ts';

	let { data } = $props();
	let creating = $state(false);
</script>

<div class="mb-4 flex items-center justify-between">
	<h1 class="text-ink text-2xl font-bold">Eventos</h1>
	<button class="btn btn-default" onclick={() => (creating = true)}>+ Novo evento</button>
</div>

{#if data.events.length === 0}
	<p class="text-ink-dim text-sm">Ainda não há eventos. Crie um para que ele apareça no /girar entre duas datas.</p>
{:else}
	<div class="border-line bg-panel overflow-x-auto rounded-2xl border">
		<table class="w-full text-left text-sm whitespace-nowrap">
			<thead class="text-ink-dim border-line border-b">
				<tr>
					<th class="p-3">Evento</th>
					<th class="p-3">Estado</th>
					<th class="p-3">Começa</th>
					<th class="p-3">Termina</th>
					<th class="p-3">Coleções</th>
					<th class="p-3">Cartas</th>
					<th class="p-3"></th>
				</tr>
			</thead>
			<tbody>
				{#each data.events as event (event.id)}
					<tr class="border-line text-ink border-b last:border-0">
						<td class="p-3 font-semibold">{event.emoji} {event.name}</td>
						<td class="p-3"><EventBadge {event} /></td>
						<td class="p-3">{shortDate(event.eventStartsAt!)}</td>
						<td class="p-3">{shortDate(event.eventEndsAt!)}</td>
						<td class="p-3">{event.collectionCount}</td>
						<td class="p-3">{event.cardCount}</td>
						<td class="p-3"><a class="btn btn-ghost text-xs" href="/admin/eventos/{event.id}" aria-label="Abrir {event.name}">Abrir</a></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if creating}
	<EventDialog onclose={() => (creating = false)} onsaved={(id) => goto(`/admin/eventos/${id}`)} />
{/if}
