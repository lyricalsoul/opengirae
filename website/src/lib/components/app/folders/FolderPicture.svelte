<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { untrack } from 'svelte';
	import { BlockTitle, Link, Navbar, Page, Popup, Preloader } from 'konsta/svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { PALETTES, refusal, type Colors, type OpenFolder } from '#lib/app/folders.ts';
	import { t } from '#lib/app/texts.ts';
	import ColorInput from '../ColorInput.svelte';

	let { opened, folder, onClose, onSaved }: { opened: boolean; folder: OpenFolder; onClose: () => void; onSaved: (colors: Colors | null) => void } = $props();

	const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);
	const FIRST = PALETTES[1]!.colors!;

	let colors = $state<Colors | null>(null);
	// what is typed, which only counts once both are full colors
	let draft = $state<Colors>(FIRST);
	let url = $state<string>();
	let loading = $state(false);
	let busy = $state(false);

	$effect(() => {
		if (opened) untrack(() => choose(folder.colors));
	});

	function choose(next: Colors | null) {
		colors = next;
		draft = { ...(next ?? FIRST) };
	}

	function type(part: keyof Colors, value: string) {
		draft = { ...draft, [part]: value };
		if (isHex(draft.dark) && isHex(draft.light)) colors = { ...draft };
	}

	let request = 0;
	async function render(wanted: Colors | null) {
		const id = ++request;
		loading = true;
		try {
			const result = await telegramTrpc.telegram.folders.preview.query({ id: folder.id, colors: wanted });
			if (!result) throw new Error('no preview');
			if (id === request) url = result.url;
		} catch {
			if (id === request) toast.error(t.inventory.previewFailed);
		} finally {
			if (id === request) loading = false;
		}
	}

	$effect(() => {
		const wanted = colors;
		if (!opened || folder.items.length === 0) return;
		const timer = setTimeout(() => render(wanted), 300);
		return () => clearTimeout(timer);
	});

	async function save() {
		busy = true;
		try {
			const result = await telegramTrpc.telegram.folders.update.mutate({ id: folder.id, colors });
			if (result.ok) onSaved(colors);
			else toast.error(refusal(result.reason));
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			busy = false;
		}
	}
</script>

<Popup {opened} onBackdropClick={onClose} inert={!opened}>
	{#if opened}
		<Page>
			<Navbar title={t.folders.picture}>
				{#snippet left()}<Link onClick={onClose}>{t.common.cancel}</Link>{/snippet}
				{#snippet right()}<Link class={busy ? 'pointer-events-none opacity-40' : ''} onClick={save}>{t.folders.save}</Link>{/snippet}
			</Navbar>
			<div class="p-4 pb-0">
				<div class="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-black/5 p-4 text-center text-black/55 dark:bg-white/10 dark:text-white/55">
					{#if folder.items.length === 0}{t.folders.pictureEmpty}{/if}
					{#if url}<img src={assetUrl(url)} alt="" class="absolute inset-0 h-full w-full object-cover {loading ? 'opacity-50' : ''}" />{/if}
					{#if loading}<Preloader class="relative" />{/if}
				</div>
			</div>
			<p class="px-8 pt-2 text-sm text-black/55 dark:text-white/55">{t.folders.pictureHint}</p>
			<BlockTitle class="mb-3!">{t.folders.colors}</BlockTitle>
			<div class="flex justify-between gap-2 px-4">
				{#each PALETTES as palette (palette.name)}
					{@const active = palette.colors?.dark === colors?.dark && palette.colors?.light === colors?.light}
					<button type="button" aria-pressed={active} onclick={() => choose(palette.colors)} class="flex min-w-0 flex-col items-center gap-1.5 text-xs text-black dark:text-white {active ? 'font-semibold' : ''}">
						<span
							class="h-11 w-11 rounded-full border border-black/10 dark:border-white/15 {active ? 'ring-primary ring-3' : ''}"
							style="background: {palette.colors ? `linear-gradient(135deg, ${palette.colors.dark} 50%, ${palette.colors.light} 50%)` : 'conic-gradient(#f43, #fb0, #3c6, #39f, #a4f, #f43)'}"
						></span>
						{t.folders.palettes[palette.name]}
					</button>
				{/each}
			</div>
			<BlockTitle class="mb-3!">{t.folders.yourColors}</BlockTitle>
			<div class="px-4 pb-8">
				<ColorInput label={t.folders.dark} value={draft.dark} onInput={(value) => type('dark', value)} />
				<ColorInput label={t.folders.light} value={draft.light} onInput={(value) => type('light', value)} />
			</div>
		</Page>
	{/if}
</Popup>
