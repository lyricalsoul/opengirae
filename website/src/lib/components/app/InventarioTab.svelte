<script lang="ts">
	import { bgImage } from '#lib/css.ts';
	import { Page, Navbar, Block, BlockFooter, SegmentedButton, Preloader, Toolbar, Button, List, ListItem, ListInput, Toggle } from 'konsta/svelte';
	import ColorInput from './ColorInput.svelte';
	import Segments from './Segments.svelte';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { MAX_BIO_LENGTH } from '@girae/database/constants';
	import { createPaginatedList } from '#lib/paginatedList.svelte.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import InfiniteScrollSentinel from './InfiniteScrollSentinel.svelte';
	import LoadError from './LoadError.svelte';
	import FavoritePicker, { type FavoriteEntry, type FavoriteType } from './FavoritePicker.svelte';
	import { t } from '#lib/app/texts.ts';
	import { auth } from '#lib/app/auth.svelte.ts';
	import { topbar, wide } from '#lib/app/wide.svelte.ts';
	import AccountSection from './AccountSection.svelte';

	type Item = { id: number; title: string; description: string; price: number; itemURL: string; type: 'background' | 'sticker' | 'profile'; theme: string | null };
	// what the player writes and picks is in 'about', the designs are the items of type 'profile'
	type Section = Item['type'] | 'about';

	let section = $state<Section>('background');
	const items = createPaginatedList<Item, { rows: Item[]; total: number }>(
		(offset) => telegramTrpc.telegram.inventory.myItems.query({ type: section as Item['type'], limit: 50, offset }) as Promise<{ rows: Item[]; total: number }>,
		(item) => item.id,
	);

	let equippedBackgroundId = $state<number | null>(null);
	let equippedStickerId = $state<number | null>(null);
	let equippedDesignId = $state<number | null>(null);
	let selectedBackgroundId = $state<number | null>(null);
	let selectedStickerId = $state<number | null>(null);
	// null is the standard one
	let selectedDesignId = $state<number | null>(null);

	let savedBio = $state('');
	let savedFavoriteColor = $state('#000000');
	let savedFavoriteCardColor = $state<string | null>(null);
	let savedBackgroundColor = $state<string | null>(null);
	let savedShowEmojis = $state(true);
	let savedCoverForSticker = $state(false);
	let bio = $state('');
	let favoriteColor = $state('#000000');
	let favoriteCardColor = $state<string | null>(null);
	let backgroundColor = $state<string | null>(null);
	let showEmojis = $state(true);
	let coverForSticker = $state(false);
	let hexDraft = $state('#000000');
	let cardHexDraft = $state('#000000');
	let backgroundHexDraft = $state('#ffffff');

	let savedAlbum = $state.raw<FavoriteEntry | null>(null);
	let savedSong = $state.raw<FavoriteEntry | null>(null);
	let favoriteAlbum = $state.raw<FavoriteEntry | null>(null);
	let favoriteSong = $state.raw<FavoriteEntry | null>(null);
	let picking = $state<FavoriteType | undefined>(undefined);

	let previewUrl = $state<string | null>(null);
	let previewLoading = $state(false);
	let saving = $state(false);
	let ready = $state(false);
	let initFailed = $state(false);

	let itemsDirty = $derived(selectedBackgroundId !== equippedBackgroundId || selectedStickerId !== equippedStickerId || selectedDesignId !== equippedDesignId);
	// the only design that draws the background color
	let edgySelected = $derived(items.items.find((item) => item.id === selectedDesignId)?.theme === 'flip3d_profile');
	let profileDirty = $derived(
		bio !== savedBio
		|| favoriteColor !== savedFavoriteColor
		|| favoriteCardColor !== savedFavoriteCardColor
		|| backgroundColor !== savedBackgroundColor
		|| showEmojis !== savedShowEmojis
		|| coverForSticker !== savedCoverForSticker
		|| favoriteAlbum?.id !== savedAlbum?.id
		|| favoriteSong?.id !== savedSong?.id,
	);
	let dirty = $derived(itemsDirty || profileDirty);
	// left out on the other sections, where the cover could hide the sticker being picked, unless it takes the sticker's place
	let previewMusic = $derived((section === 'about' || coverForSticker) && !!(favoriteAlbum || favoriteSong));

	async function init() {
		const [equipped, profile] = await Promise.all([
			telegramTrpc.telegram.store.equippedItemIds.query(),
			telegramTrpc.telegram.inventory.myProfile.query(),
		]);
		equippedBackgroundId = equipped.background;
		equippedStickerId = equipped.sticker;
		equippedDesignId = equipped.profile;
		selectedBackgroundId = equipped.background;
		selectedStickerId = equipped.sticker;
		selectedDesignId = equipped.profile;
		savedBio = profile.bio;
		savedFavoriteColor = profile.favoriteColor;
		savedFavoriteCardColor = profile.favoriteCardColor;
		savedShowEmojis = !profile.hideEmojis;
		savedCoverForSticker = profile.replaceStickerWithCover;
		coverForSticker = profile.replaceStickerWithCover;
		savedAlbum = profile.favoriteAlbum;
		savedSong = profile.favoriteSong;
		favoriteAlbum = profile.favoriteAlbum;
		favoriteSong = profile.favoriteSong;
		bio = profile.bio;
		favoriteColor = profile.favoriteColor;
		favoriteCardColor = profile.favoriteCardColor;
		savedBackgroundColor = profile.backgroundColor;
		backgroundColor = profile.backgroundColor;
		backgroundHexDraft = profile.backgroundColor ?? '#ffffff';
		showEmojis = !profile.hideEmojis;
		hexDraft = profile.favoriteColor;
		cardHexDraft = profile.favoriteCardColor ?? '#000000';
		ready = true;
		renderPreview();
	}

	async function start() {
		initFailed = false;
		try {
			await init();
		} catch {
			initFailed = true;
		}
	}

	let previewId = 0;
	async function renderPreview() {
		const id = ++previewId;
		previewLoading = true;
		try {
			const result = await telegramTrpc.telegram.inventory.render.query({
				backgroundId: selectedBackgroundId ?? undefined,
				stickerId: selectedStickerId,
				designId: selectedDesignId,
				bio,
				favoriteColor,
				favoriteCardColor,
				backgroundColor,
				hideEmojis: !showEmojis,
				...(previewMusic ? { favoriteAlbumId: favoriteAlbum?.id ?? null, favoriteSongId: favoriteSong?.id ?? null, replaceStickerWithCover: coverForSticker } : {}),
			});
			// covers make some previews slower, so an older one can arrive last
			if (!result) throw new Error('no preview');
			if (id === previewId) previewUrl = result.url;
		} catch {
			if (id === previewId) toast.error(t.inventory.previewFailed);
		} finally {
			if (id === previewId) previewLoading = false;
		}
	}

	$effect(() => {
		if (section !== 'about') items.reset();
	});

	// debounced: bio is typed continuously, unlike picking a background/sticker
	let previewDebounce: ReturnType<typeof setTimeout>;
	$effect(() => {
		selectedBackgroundId;
		selectedStickerId;
		selectedDesignId;
		bio;
		favoriteColor;
		favoriteCardColor;
		backgroundColor;
		showEmojis;
		coverForSticker;
		previewMusic;
		favoriteAlbum;
		favoriteSong;
		if (!ready) return;
		clearTimeout(previewDebounce);
		previewDebounce = setTimeout(renderPreview, 400);
	});

	start();

	// null is no sticker. picking one gives it back the place the album's cover had taken
	function pickSticker(id: number | null) {
		selectedStickerId = id;
		coverForSticker = false;
	}

	// from the color square, always a full color, or typed, which only counts once it is one
	const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

	function setColor(value: string) {
		hexDraft = value;
		if (isHex(value)) favoriteColor = value;
	}

	function setCardColor(value: string) {
		cardHexDraft = value;
		if (isHex(value)) favoriteCardColor = value;
	}

	function clearCardColor() {
		favoriteCardColor = null;
		cardHexDraft = '#000000';
	}

	function setBackgroundColor(value: string) {
		backgroundHexDraft = value;
		if (isHex(value)) backgroundColor = value;
	}

	function clearBackgroundColor() {
		backgroundColor = null;
		backgroundHexDraft = '#ffffff';
	}

	async function save() {
		saving = true;
		const album = favoriteAlbum;
		const song = favoriteSong;
		const cover = coverForSticker;
		const [backgroundId, stickerId, designId] = [selectedBackgroundId, selectedStickerId, selectedDesignId];
		try {
			await Promise.all([
				itemsDirty
					? telegramTrpc.telegram.inventory.save.mutate({
						// only what changed, or an open tab would undo what was equipped in the chat
						backgroundId: backgroundId === equippedBackgroundId ? undefined : backgroundId ?? undefined,
						stickerId: stickerId === equippedStickerId ? undefined : stickerId,
						designId: designId === equippedDesignId ? undefined : designId,
					})
					: null,
				profileDirty
					? telegramTrpc.telegram.inventory.saveProfile.mutate({
						bio, favoriteColor, favoriteCardColor, backgroundColor, hideEmojis: !showEmojis,
						favoriteAlbumId: album?.id ?? null, favoriteSongId: song?.id ?? null, replaceStickerWithCover: cover,
					})
					: null,
			]);
			equippedBackgroundId = backgroundId;
			equippedStickerId = stickerId;
			equippedDesignId = designId;
			savedBio = bio;
			savedFavoriteColor = favoriteColor;
			savedFavoriteCardColor = favoriteCardColor;
			savedBackgroundColor = backgroundColor;
			savedShowEmojis = showEmojis;
			savedCoverForSticker = cover;
			savedAlbum = album;
			savedSong = song;
		} catch {
			toast.error(t.common.saveFailed);
		} finally {
			saving = false;
		}
	}
</script>

<Page class="pb-safe-24">
	<Navbar {...topbar} title={t.inventory.title} />

	{#if initFailed}
		<LoadError onRetry={start} />
	{:else}
	<div class="lg:flex lg:items-start">
	<div class="lg:sticky lg:top-18 lg:w-7/12 lg:shrink-0">
	<Block class="lg:mt-4! lg:mb-0!">
		{#if previewUrl}
			<div
				class="aspect-3/2 w-full rounded-lg bg-cover bg-center"
				class:opacity-50={previewLoading}
				style={bgImage(previewUrl)}
			></div>
		{:else}
			<div class="flex aspect-3/2 w-full items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
				{#if previewLoading || !ready}<Preloader />{:else}{t.inventory.noPreview}{/if}
			</div>
		{/if}
	</Block>
	{#if dirty && wide.current}
		<div class="flex items-center justify-between gap-4 p-4 text-black/55 dark:text-white/55">
			{t.inventory.unsaved}
			<div class="w-32">{@render saveButton()}</div>
		</div>
	{/if}
	</div>

	<div class="lg:min-w-0 lg:flex-1">
	<div class="p-4 pt-0 lg:pt-4">
		<Segments>
			{@render segment(t.store.backgrounds, 'background')}
			{@render segment(t.store.stickers, 'sticker')}
			{@render segment(t.store.designs, 'profile')}
			{@render segment(t.inventory.profile, 'about')}
		</Segments>
	</div>

	{#snippet segment(label: string, value: Section)}
		<SegmentedButton class="px-0.5! text-[13px]! whitespace-nowrap" active={section === value} onClick={() => (section = value)}>{label}</SegmentedButton>
	{/snippet}

	{#snippet favoriteRow(label: string, type: FavoriteType, entry: FavoriteEntry | null)}
		<ListItem link header={label} title={entry?.name ?? t.inventory.choose} subtitle={entry?.artistName ?? ''} onClick={() => (picking = type)}>
			{#snippet media()}
				<div class="h-12 w-12 rounded-lg bg-black/10 bg-cover bg-center dark:bg-white/10" style={entry?.artworkUrl ? bgImage(entry.artworkUrl) : ''}></div>
			{/snippet}
		</ListItem>
	{/snippet}

	{#snippet tile(title: string, imageUrl: string | undefined, selected: boolean, equipped: boolean, onclick: () => void)}
		<button
			type="button"
			{onclick}
			class="ios:rounded-2xl material:rounded-xl relative flex flex-col overflow-hidden border-2 bg-black/5 text-left transition-colors dark:bg-white/5 {selected ? 'border-primary' : 'border-transparent'}"
		>
			<div class="{section === 'profile' ? 'aspect-3/2' : 'aspect-3/1'} w-full bg-cover bg-center" style={imageUrl ? bgImage(imageUrl) : ''}></div>
			<div class="min-w-0 p-2">
				<div class="truncate text-sm font-bold text-black dark:text-white">{title}</div>
				{#if equipped}
					<div class="text-xs text-black/55 dark:text-white/55">{t.store.equipped}</div>
				{/if}
			</div>
		</button>
	{/snippet}

	{#if section === 'sticker'}
		<List strong outline inset={wide.current} class="my-0!">
			<ListItem title={t.inventory.coverForSticker}>
				{#snippet after()}
					<Toggle bind:checked={coverForSticker} disabled={!favoriteAlbum && !coverForSticker} />
				{/snippet}
			</ListItem>
		</List>
		<BlockFooter class="mt-2! mb-0!">{favoriteAlbum ? t.inventory.coverHint : t.inventory.coverNeedsAlbum}</BlockFooter>
	{/if}

	{#if section === 'profile' && edgySelected}
		<Block strong outline inset={wide.current} class="my-0!">
			<ColorInput label={t.inventory.backgroundColor} value={backgroundHexDraft} onInput={setBackgroundColor} clear={{ label: t.inventory.clearBackgroundColor, active: !!backgroundColor, onclick: clearBackgroundColor }} />
		</Block>
	{/if}

	{#if section === 'about'}
		<Block strong outline inset={wide.current} class="lg:mt-4!">
			<ListInput
				component="div"
				type="textarea"
				label={t.inventory.bio}
				placeholder={t.inventory.bioHint}
				maxlength={MAX_BIO_LENGTH}
				bind:value={bio}
				inputClass="min-h-24 resize-none !bg-black/5 dark:!bg-white/10 rounded-lg px-2"
			/>
			<p class="mt-1 text-right text-xs text-black/45 dark:text-white/45">{bio.length}/{MAX_BIO_LENGTH}</p>
			<ColorInput label={t.inventory.color} value={hexDraft} onInput={setColor} />
			<ColorInput label={t.inventory.cardColor} value={cardHexDraft} onInput={setCardColor} clear={{ label: t.inventory.clearCardColor, active: !!favoriteCardColor, onclick: clearCardColor }} />
			<div class="mt-4 flex items-center justify-between">
				<span class="text-sm text-black dark:text-white">{t.inventory.showEmojis}</span>
				<Toggle bind:checked={showEmojis} />
			</div>
		</Block>
		<List strong outline inset={wide.current}>
			{@render favoriteRow(t.inventory.album, 'album', favoriteAlbum)}
			{@render favoriteRow(t.inventory.song, 'single', favoriteSong)}
		</List>
		<BlockFooter>{t.inventory.colorTip}</BlockFooter>
		{#if auth.surface === 'browser' && auth.player}<AccountSection />{/if}
	{:else if items.resetLoading}
		<div class="flex justify-center p-8"><Preloader /></div>
	{:else if items.error && items.items.length === 0}
		<LoadError onRetry={items.reset} />
	{:else}
		<div class="grid grid-cols-2 gap-4 p-4">
			{#if section === 'sticker'}
				{@render tile(t.inventory.noSticker, undefined, selectedStickerId === null, equippedStickerId === null, () => pickSticker(null))}
			{:else if section === 'profile'}
				{@render tile(t.inventory.standard, '/designs/default_profile.jpg', selectedDesignId === null, equippedDesignId === null, () => (selectedDesignId = null))}
			{/if}
			{#each items.items as item (item.id)}
				{#if item.type === 'profile'}
					{@render tile(item.title, item.itemURL, selectedDesignId === item.id, equippedDesignId === item.id, () => (selectedDesignId = item.id))}
				{:else if item.type === 'background'}
					{@render tile(item.title, item.itemURL, selectedBackgroundId === item.id, equippedBackgroundId === item.id, () => (selectedBackgroundId = item.id))}
				{:else}
					{@render tile(item.title, item.itemURL, selectedStickerId === item.id, equippedStickerId === item.id, () => pickSticker(item.id))}
				{/if}
			{/each}
		</div>
		<InfiniteScrollSentinel list={items} />
	{/if}
	</div>
	</div>
	{/if}
</Page>

{#snippet saveButton()}
	<Button rounded disabled={saving} onClick={save}>
		{#if saving}
			<Preloader colors={{ iconIos: 'text-white', iconMaterial: 'text-white' }} class="h-4 w-4" />
		{:else}
			{t.inventory.save}
		{/if}
	</Button>
{/snippet}

{#if dirty && !wide.current}
	<Toolbar class="left-0 bottom-safe-16 fixed z-20" innerClass="items-center">
		<div class="left">{t.inventory.unsaved}</div>
		<div class="right">{@render saveButton()}</div>
	</Toolbar>
{/if}

<FavoritePicker
	type={picking}
	selected={picking === 'single' ? favoriteSong : favoriteAlbum}
	onPick={(entry) => (picking === 'single' ? (favoriteSong = entry) : (favoriteAlbum = entry))}
	onClose={() => (picking = undefined)}
/>
