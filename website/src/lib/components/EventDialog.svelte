<script lang="ts">
	import Modal from '#lib/components/Modal.svelte';
	import { fromInput, toInput } from '#lib/eventDates.ts';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

	type Event = { id: number; name: string; emoji: string; drawImageUrl: string | null; eventStartsAt: Date | null; eventEndsAt: Date | null };

	// without an event it creates one. bringing one back only asks for the new dates
	let { event, bringBack, onclose, onsaved }: { event?: Event; bringBack?: { cardCount: number }; onclose: () => void; onsaved: (id: number) => unknown } = $props();

	// svelte-ignore state_referenced_locally -- the dialog is mounted again each time it opens
	const initial = event;
	// svelte-ignore state_referenced_locally
	const dates = bringBack ? undefined : event;
	let name = $state(initial?.name ?? '');
	let emoji = $state(initial?.emoji ?? '');
	let drawImageUrl = $state(initial?.drawImageUrl ?? '');
	let starts = $state(dates?.eventStartsAt ? toInput(dates.eventStartsAt) : '');
	let ends = $state(dates?.eventEndsAt ? toInput(dates.eventEndsAt) : '');
	let busy = $state(false);
	let nameTaken = $state(false);

	const wrongOrder = $derived(!!starts && !!ends && ends <= starts);
	const title = $derived(!event ? 'Novo evento' : bringBack ? `Trazer ${event.name} de volta` : 'Editar evento');

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (wrongOrder || busy) return;
		busy = true;
		nameTaken = false;
		try {
			const when = { startsAt: fromInput(starts).toISOString(), endsAt: fromInput(ends).toISOString() };
			const details = { name, emoji, drawImageUrl: drawImageUrl || null };
			const result = event
				? { id: event.id, ...(await trpc().events.update.mutate({ id: event.id, ...when, ...(bringBack ? {} : details) })) }
				: await trpc().events.create.mutate({ ...details, ...when });
			if (result.ok) {
				toast.success(!event ? 'Evento criado' : bringBack ? 'O evento voltará' : 'Evento atualizado');
				await onsaved(result.id);
				onclose();
			} else if (result.reason === 'name') nameTaken = true;
			else toast.error(result.reason === 'dates' ? 'O término precisa ser depois do começo' : 'Este evento não existe mais');
		} catch {
			toast.error('Não foi possível salvar o evento');
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open={() => true, (open) => !open && onclose()} {title} widthClass="max-w-lg">
	<form onsubmit={save} class="flex flex-col gap-3">
		{#if !bringBack}
			<div class="grid grid-cols-[1fr_5.5rem] gap-3">
				<label class="text-ink-dim text-xs">
					Nome
					<input bind:value={name} class={['field mt-1', nameTaken && 'border-magenta!']} maxlength="64" required oninput={() => (nameTaken = false)} />
					{#if nameTaken}<span class="text-magenta mt-1 block">Já existe uma categoria com esse nome.</span>{/if}
				</label>
				<label class="text-ink-dim text-xs">
					Emoji
					<input bind:value={emoji} class="field mt-1" maxlength="16" required />
				</label>
			</div>
			<label class="text-ink-dim text-xs">
				Imagem (URL)
				<input type="url" bind:value={drawImageUrl} class="field mt-1" />
			</label>
		{/if}
		<div class="flex flex-wrap gap-3">
			<label class="text-ink-dim min-w-0 flex-1 basis-48 text-xs">
				Começa
				<input type="datetime-local" bind:value={starts} class="field mt-1" required />
			</label>
			<label class="text-ink-dim min-w-0 flex-1 basis-48 text-xs">
				Termina
				<input type="datetime-local" bind:value={ends} class={['field mt-1', wrongOrder && 'border-magenta!']} aria-invalid={wrongOrder} required />
				{#if wrongOrder}<span class="text-magenta mt-1 block">Precisa ser depois do começo.</span>{/if}
			</label>
		</div>
		<p class="text-ink-dim text-sm">
			{#if bringBack}{bringBack.cardCount === 1 ? 'A carta voltará' : `As ${bringBack.cardCount} cartas voltarão`} ao /girar no começo do evento.{' '}{/if}Horário de Brasília.
		</p>
		<div class="mt-2 flex justify-end gap-2">
			<button type="button" class="btn btn-ghost" onclick={onclose}>Cancelar</button>
			<button type="submit" class="btn btn-default disabled:opacity-50" disabled={busy || wrongOrder}>{!event ? 'Criar' : bringBack ? 'Trazer de volta' : 'Salvar'}</button>
		</div>
	</form>
</Modal>
