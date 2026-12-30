<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MAX_BIO_LENGTH } from '@girae/database/constants';
	import { MAX_PAGE_STICKERS, PAGE_FONTS } from '@girae/database/pageStyle';
	import { fill, type Locale } from '@girae/i18n';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { EditorPage, PageSticker } from '#lib/server/player/profile.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import { FONTS, nameSize } from './fonts';
	import { EDITOR, inkOn, thumbOf, type EditorTab } from './keys';
	import PageTop from './PageTop.svelte';
	import Pages from './Pages.svelte';
	import Picker from './Picker.svelte';

	let { shown, name }: { shown: EditorPage; name: string } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.profile.editor);
	const { inventory, cards } = telegramTrpc.telegram;

	type Values = EditorPage['saved'];
	type Field = keyof Values;
	type Favorite = 'card' | 'album' | 'song';
	const onCard = $derived(shown.tab.startsWith('card-'));
	const tabs = $derived((Object.keys(EDITOR) as EditorTab[]).filter((k) => k.startsWith('card-') === onCard));
	const STORE_OF = { background: 'fundos', sticker: 'stickers', profile: 'visuais' } as const;
	const COLORS = ['#ff94db', '#ff2e88', '#ffc530', '#ff7a3d', '#b9f03c', '#33e6da', '#7db4ff', '#b79bff', '#ffffff', '#120e16'];

	// only what was touched here, so saving doesn't undo what changed in a chat meanwhile
	let edits = $state.raw<Partial<Values>>({});
	const now = $derived<Values>({ ...shown.saved, ...edits });
	const set = (change: Partial<Values>) => {
		edits = { ...edits, ...change };
		act.hush();
	};
	const plain = (value: Values[Field] | undefined) => (Array.isArray(value) ? JSON.stringify(value) : value && typeof value === 'object' ? value.id : value);
	const changed = $derived((Object.keys(edits) as Field[]).filter((f) => plain(edits[f]) !== plain(shown.saved[f])));
	const has = (field: Field) => changed.includes(field);
	// picking a sticker also takes the cover off, and that isn't a change of its own
	const told = $derived(changed.filter((f) => f !== 'cover' || !has('sticker')));
	const summary = $derived(
		told.length > 3 ? fill(t.many, { count: told.length })
		: told.length ? fill(t.changed, { what: new Intl.ListFormat(HTML_LANG[locale]).format(told.map((f) => t.what[f])) }) : ''
	);

	// what the open tab lists, with a way to choose none
	type Tile = { id: number | null; title: string; itemURL?: string; theme: EditorPage['items']['rows'][number]['theme'] };
	const none = $derived<Tile[]>(
		shown.items.page > 1 || shown.query || shown.tab === 'card-fundo' || shown.tab === 'stickers' ? []
		: shown.tab === 'card-visual' ? [{ id: null, title: t.standard, itemURL: '/designs/default_profile.jpg', theme: null }]
		: [{ id: null, title: shown.tab === 'fundo' ? t.onlyColor : t.noSticker, theme: null }]
	);
	const tiles = $derived<Tile[]>(shown.type ? [...none, ...shown.items.rows] : []);
	const isOn = (id: number | null) =>
		shown.tab === 'stickers' ? now.pageStickers.some((s) => s.id === id)
		: id === ((shown.tab === 'fundo' ? now.pageBackground : shown.tab === 'card-visual' ? now.design : shown.tab === 'card-fundo' ? now.background : now.sticker)?.id ?? null);
	function pick({ id, itemURL, theme }: Tile) {
		const item = id === null ? null : { id, theme };
		if (shown.tab === 'stickers') toggle(id!, itemURL!);
		else if (shown.tab === 'fundo') set({ pageBackground: id === null ? null : { id, url: itemURL! } });
		else if (shown.tab === 'card-visual') set({ design: item });
		else if (shown.tab === 'card-fundo') set({ background: item });
		// a sticker takes back the place the album's cover had
		else set({ sticker: item, cover: false });
	}

	let top = $state<ReturnType<typeof PageTop>>();
	let noRoom = $state(false);
	const look = $derived({ color: now.pageColor, font: now.pageFont, background: now.pageBackground, stickers: now.pageStickers });
	const setStickers = (pageStickers: PageSticker[]) => {
		noRoom = false;
		set({ pageStickers });
	};
	function toggle(id: PageSticker['id'], url: string | null) {
		if (now.pageStickers.some((s) => s.id === id)) setStickers(now.pageStickers.filter((s) => s.id !== id));
		else noRoom = !top!.add(id, url);
	}
	// a mouse can take one from the list to the page. a finger scrolls the list, so there a tap puts it on
	let held: { x: number; y: number; id: PageSticker['id']; url: string | null } | undefined;
	let carried = false;
	const hold = (e: PointerEvent, id: PageSticker['id'], url: string | null) => {
		carried = false;
		if (e.pointerType === 'mouse' && !e.button) held = { x: e.clientX, y: e.clientY, id, url };
	};
	function carry(e: PointerEvent) {
		if (!held || Math.hypot(e.clientX - held.x, e.clientY - held.y) < 8) return;
		noRoom = !top!.carry(e, held.id, held.url);
		held = undefined;
		carried = true;
	}
	const tapped = (work: () => void) => () => { if (!carried) work(); carried = false; };

	// an empty bio may be the one every player starts with, so it's only sent when it was changed
	const looks = $derived({
		...(has('bio') ? { bio: now.bio } : {}), favoriteColor: now.color, favoriteCardColor: now.cardColor, backgroundColor: now.backgroundColor, hideEmojis: !now.emojis,
		...(shown.discoteca ? { favoriteAlbumId: now.album?.id ?? null, favoriteSongId: now.song?.id ?? null, replaceStickerWithCover: now.cover } : {}),
	});
	const asked = $derived(JSON.stringify({ ...looks, backgroundId: now.background?.id, stickerId: now.sticker?.id ?? null, designId: now.design?.id ?? null, ...(has('card') && now.card ? { favoriteCardId: now.card.id } : {}) }));
	const settled = debounced(() => asked, 400);
	let preview = $state.raw<{ of: string; url?: string }>();
	$effect(() => {
		if (!onCard) return;
		const of = settled.current;
		let stale = false;
		inventory.render.query(JSON.parse(of)).then((made) => made?.url, () => undefined).then((url) => { if (!stale) preview = { of, url }; });
		return () => { stale = true; };
	});
	const ready = $derived(preview?.of === asked);

	const act = changes(() => site.profile.failed);
	const save = () => act.run(async () => {
		const id = (field: 'design' | 'sticker') => (has(field) ? (now[field]?.id ?? null) : undefined);
		if (has('design') || has('sticker') || has('background')) await inventory.save.mutate({ backgroundId: has('background') ? now.background?.id : undefined, stickerId: id('sticker'), designId: id('design') });
		if (has('pageColor') || has('pageFont') || has('pageBackground') || has('pageStickers')) await inventory.savePage.mutate({
			color: has('pageColor') ? now.pageColor : undefined,
			font: has('pageFont') ? now.pageFont : undefined,
			backgroundId: has('pageBackground') ? (now.pageBackground?.id ?? null) : undefined,
			stickers: has('pageStickers') ? now.pageStickers.map(({ url: _, ...s }) => s) : undefined,
		});
		if (has('card') && now.card) await cards.setFavorite.mutate({ id: now.card.id });
		if (changed.some((f) => !['design', 'background', 'sticker', 'card'].includes(f) && !f.startsWith('page'))) await inventory.saveProfile.mutate({
			bio: has('bio') ? now.bio : undefined,
			favoriteColor: has('color') ? now.color : undefined,
			favoriteCardColor: has('cardColor') ? now.cardColor : undefined,
			backgroundColor: has('backgroundColor') ? now.backgroundColor : undefined,
			hideEmojis: has('emojis') ? !now.emojis : undefined,
			favoriteAlbumId: has('album') ? (now.album?.id ?? null) : undefined,
			favoriteSongId: has('song') ? (now.song?.id ?? null) : undefined,
			replaceStickerWithCover: has('cover') ? now.cover : undefined,
		});
		return t.saved;
	}, () => (edits = {}));

	beforeNavigate((to) => {
		if (!changed.length || to.to?.url.pathname === page.url.pathname) return;
		if (to.willUnload || !confirm(t.leave)) to.cancel();
	});

	// the profile's empty places open the picker of what is missing
	const FAVORITES: Favorite[] = $derived(shown.discoteca ? ['card', 'album', 'song'] : ['card']);
	let picking = $state<Favorite>();
	onMount(() => {
		const wanted = page.url.searchParams.get('escolher');
		picking = FAVORITES.find((f) => f === wanted);
	});
	type Row = { id: number; name: string; imageUrl: string | null; by: string | null };
	const load = (what: Favorite) => async (opts: { query?: string; limit: number; offset: number }): Promise<{ rows: Row[]; total: number }> => {
		if (what === 'card') {
			const { rows, total } = await cards.mine.query(opts);
			return { total, rows: rows.map((r) => ({ id: r.id, name: r.name, imageUrl: r.imageUrl, by: r.subcategoryName })) };
		}
		const { rows, total } = await inventory.myDiscoteca.query({ ...opts, type: what === 'album' ? 'album' : 'single' });
		return { total, rows: rows.map((r) => ({ id: r.id, name: r.name, imageUrl: r.artworkUrl, by: r.artistName })) };
	};
	const to = (tab: EditorTab) => `${localized('/beta/perfil/editar', locale)}?ver=${tab}`;
	let typing: ReturnType<typeof setTimeout>;
	function search(query: string, wait = 0) {
		clearTimeout(typing);
		const from = shown.tab;
		typing = setTimeout(() => {
			if (shown.tab === from) void goto(to(from) + (query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ''), { reset: false, replace: true });
		}, wait);
	}
	onMount(() => () => clearTimeout(typing));
	const both = $derived(shown.tab === 'favoritos' || shown.tab === 'bio');
</script>

{#snippet icon(k: EditorTab)}
	{#if k === 'fundo' || k === 'card-fundo'}<rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 17 5-5 4 4 3-3 4 4" /><circle cx="15.5" cy="9.5" r="1.3" />
	{:else if k === 'stickers' || k === 'card-sticker'}<path d="M20 12.5V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h5.5zM12.5 20v-4.5a3 3 0 0 1 3-3H20" />
	{:else if k === 'favoritos'}<path d="M12 20S4 15 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15 12 20 12 20z" />
	{:else if k === 'card-visual'}<rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="11" r="2.2" /><path d="M13.5 10H18M13.5 14H18" />
	{:else}<path d="M5 6h14M5 11h14M5 16h8" />{/if}
{/snippet}

{#snippet color(label: string, value: string | null, field: 'color' | 'cardColor' | 'backgroundColor', fallback: string, clear?: string)}
	<li>
		<input type="color" aria-label={label} value={value ?? '#ffffff'} class={{ unset: !value }} oninput={(e) => set({ [field]: e.currentTarget.value })} />
		<div><b>{label}</b>{value?.toUpperCase() ?? fallback}</div>
		{#if clear && value}<button class="link" onclick={() => set({ [field]: null })}>{clear}</button>{/if}
	</li>
{/snippet}

<svelte:window onpointermove={carry} onpointerup={() => (held = undefined)} />

<div class="room">
	<div class="side">
		<div class="bar">
			<nav class="which" aria-label={site.profile.edit}>
				<a href={to('fundo')} aria-current={onCard ? undefined : 'true'} data-sveltekit-reset="false">{t.page}</a>
				<a href={to('card-visual')} aria-current={onCard ? 'true' : undefined} data-sveltekit-reset="false">{site.profile.card.title}</a>
			</nav>
			{#if changed.length}
				<button class="link" onclick={() => (edits = {})} disabled={act.busy}>{t.undo}</button>
				<button class="btn pink" onclick={save} disabled={act.busy}>{t.save}</button>
			{:else}<a class="link" href={localized('/beta/perfil', locale)}>{t.back}</a>{/if}
		</div>
		{#if onCard}
			<div class={{ frame: true, picture: true, waiting: !ready }} aria-busy={!ready}>
				{#if preview?.url}<img src={preview.url} alt={fill(site.profile.picture, { name })} />
				{:else if ready}<p>{site.profile.noPicture}</p>{/if}
			</div>
		{:else}
			<div class="frame page">
				<PageTop bind:this={top} {name} face={page.data.purse?.face} bio={now.bio} {look} card={now.card} numbers={shown} onstickers={setStickers} />
				<!-- the rest of the page, as far as it can be changed here -->
				<div class="below" aria-hidden="true">
					<b>{site.profile.favorites}</b>
					<ul>
						{#each FAVORITES.filter((f) => f !== 'card' || !now.card || !now.pageStickers.some((s) => s.id === 'card')) as f (f)}
							<li>{#if now[f]?.imageUrl?.endsWith('.mp4')}<video src={now[f]?.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if now[f]?.imageUrl}<img src={thumbOf(now[f].imageUrl)} alt="" />{:else}<i></i>{/if}<strong>{now[f]?.name ?? ''}</strong>{site.profile.favorite[f]}</li>
						{/each}
					</ul>
				</div>
			</div>
		{/if}
		<p role="status" class={{ told: act.said || noRoom }}>{act.said || (noRoom ? fill(t.full, { count: MAX_PAGE_STICKERS }) : summary || (shown.tab === 'stickers' && (shown.items.total || now.card) ? t.drag : ''))}</p>
	</div>

	<nav class={{ tabs: true, few: onCard }} aria-label={onCard ? site.profile.card.title : t.page}>
		{#each tabs as k (k)}
			<a class={k} href={to(k)} aria-current={k === shown.tab ? 'true' : undefined} data-sveltekit-reset="false">
				<i aria-hidden="true">
					{#if k === 'cor' || k === 'card-cores'}<span class="dot" style="background: {k === 'cor' ? now.pageColor : now.color}"></span>
					{:else if k === 'letra'}<span style="font: {FONTS[now.pageFont].css}; font-size: 1.6rem; line-height: 1">Aa</span>
					{:else}<svg viewBox="0 0 24 24">{@render icon(k)}</svg>{/if}
				</i>
				<span>{t.tabs[k]}</span>{#if k === 'favoritos'}<span class="more">{t.tabs.more}</span>{/if}
			</a>
		{/each}
	</nav>

	<div class={{ list: true, both }}>
		<div class={{ head: true, [shown.tab]: true }}>
			<h1 class="title">{t.tabs[shown.tab]}</h1>
			{#if shown.type}<a class="link" href={localized(`/beta/loja/${STORE_OF[shown.type]}`, locale)}>{t.store}</a>{/if}
		</div>

		{#if shown.type}
			{#if (shown.type === 'background' || shown.type === 'sticker') && (shown.items.total || shown.query)}
				<!-- typing goes on while the list loads, so the box keeps its own text -->
				{#key shown.tab}
					<form role="search" onsubmit={(e) => { e.preventDefault(); search(String(new FormData(e.currentTarget).get('q'))); }}>
						<input type="search" name="q" maxlength="100" placeholder={t.find} aria-label={t.search[shown.type]} enterkeyhint="search" defaultValue={shown.query} oninput={(e) => search(e.currentTarget.value, 300)} />
					</form>
				{/key}
			{/if}
			{#if tiles.length || shown.tab === 'stickers'}
				<ul class="tiles {shown.type}">
					{#if shown.tab === 'stickers' && shown.items.page === 1 && !shown.query}
						<li class="own">
							<button aria-pressed={!!now.card && now.pageStickers.some((s) => s.id === 'card')} onpointerdown={(e) => now.card && hold(e, 'card', null)} onclick={tapped(() => (now.card ? toggle('card', null) : (picking = 'card')))}>
								{#if now.card?.imageUrl?.endsWith('.mp4')}<video src={now.card?.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if now.card?.imageUrl}<img src={thumbOf(now.card.imageUrl)} alt="" draggable="false" />{:else}<i></i>{/if}
								<span><b>{site.profile.favorite.card}</b>{now.card?.name ?? site.profile.pick}</span>
							</button>
						</li>
					{/if}
					{#each tiles as tile (tile.id)}
						<li class={{ plain: !tile.itemURL }}>
							<button aria-pressed={isOn(tile.id)} onpointerdown={(e) => shown.tab === 'stickers' && hold(e, tile.id!, tile.itemURL!)} onclick={tapped(() => pick(tile))}>
								{#if tile.itemURL}<img src={tile.itemURL} alt="" loading="lazy" draggable="false" />{/if}
								<b>{tile.title}</b>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if !shown.items.total}<p class="none">{shown.query ? t.noneFound : t.noneOwned}</p>{/if}
			<Pages of={shown.items} />
		{:else if shown.tab === 'cor'}
			<div class="colors">
				{#each COLORS as c (c)}<button style="background: {c}" aria-label={c.toUpperCase()} aria-pressed={c === now.pageColor.toLowerCase()} onclick={() => set({ pageColor: c })}></button>{/each}
			</div>
			<label class="any"><input type="color" value={now.pageColor} oninput={(e) => set({ pageColor: e.currentTarget.value })} />{t.anyColor}</label>
		{:else if shown.tab === 'letra'}
			<ul class="fonts">
				{#each PAGE_FONTS as f (f)}
					<li><button aria-pressed={f === now.pageFont} style="--color: {now.pageColor}; --on: {inkOn(now.pageColor)}" onclick={() => set({ pageFont: f })}>
						<span style="font: {FONTS[f].css}; font-size: {nameSize(name, f, 19, 84)}cqi; line-height: 1.1">{name}</span>{t.fonts[f]}
					</button></li>
				{/each}
			</ul>
		{:else if shown.tab === 'card-cores'}
			<ul class="about">
				{@render color(t.color, now.color, 'color', '')}
				{@render color(t.cardColor, now.cardColor, 'cardColor', t.automatic, t.clear)}
				<!-- the only design that draws it -->
				{#if now.design?.theme === 'flip3d_profile'}{@render color(t.backgroundColor, now.backgroundColor, 'backgroundColor', t.white, t.clearWhite)}{/if}
				<li><label><input type="checkbox" checked={now.emojis} onchange={(e) => set({ emojis: e.currentTarget.checked })} />{t.emojis}</label></li>
				{#if shown.discoteca}<li><label><input type="checkbox" checked={now.cover} disabled={!now.album && !now.cover} onchange={(e) => set({ cover: e.currentTarget.checked })} />{t.cover}</label></li>{/if}
			</ul>
		{:else}
			<!-- a phone has one tab for these two -->
			<ul class={{ about: true, other: shown.tab === 'bio' }}>
				{#each FAVORITES as f (f)}
					<li>
						{#if now[f]?.imageUrl?.endsWith('.mp4')}<video src={now[f]?.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if now[f]?.imageUrl}<img src={thumbOf(now[f].imageUrl)} alt="" />{:else}<i></i>{/if}
						<div><b>{site.profile.favorite[f]}</b>{now[f]?.name ?? t.none}</div>
						<button class="link" onclick={() => (picking = f)} aria-label="{now[f] ? t.change : site.profile.pick}: {site.profile.favorite[f]}">{now[f] ? t.change : site.profile.pick}</button>
					</li>
				{/each}
			</ul>
			<div class={{ bio: true, other: shown.tab === 'favoritos' }}>
				<label for="bio">{t.bio}</label>
				<textarea id="bio" rows="4" maxlength={MAX_BIO_LENGTH} placeholder={t.bioHint} value={now.bio} oninput={(e) => set({ bio: e.currentTarget.value })}></textarea>
				<p class="length">{now.bio.length}/{MAX_BIO_LENGTH}</p>
			</div>
		{/if}
	</div>
</div>

{#if picking}
	{const what = $derived(picking)}
	{#key what}
		<Picker title={site.profile.favorite[what]} search={t.search[what]} none={t.noneFound} below={(r) => r.by} load={load(what)}
			remove={what !== 'card' && now[what] ? { text: t.remove, run: () => set({ [what]: null }) } : undefined}
			onpick={({ id, name, by, imageUrl }) => set({ [what]: { id, name, by, imageUrl } })} onclose={() => (picking = undefined)} />
	{/key}
{/if}

<style>
	/* the same colors in the dark, like the bands on the profile */
	.room {
		--fg: var(--ink);
		--bg: #fff;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 7.6rem clamp(20rem, 29vw, 27rem);
		min-height: var(--room);
		background: #ffc530;
		color: var(--ink);
	}
	.side {
		position: sticky;
		top: var(--bar);
		z-index: 2;
		display: flex;
		flex-direction: column;
		align-self: start;
		gap: 1.1rem;
		height: var(--room);
		padding: 1.4rem 2rem 1.8rem clamp(1.25rem, 4vw, 4rem);
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 0 1.1rem;
		min-height: 3.25rem;
	}
	.bar > * {
		flex: none;
	}
	/* always there, so what is above doesn't move when it speaks */
	.side > p {
		min-height: 1.25em;
		font-weight: 600;
		line-height: 1.25;
	}
	.which {
		display: flex;
		margin-right: auto;
		gap: 0.4rem;
	}
	.which a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		padding: 0 0.8rem;
		font: italic 900 1.5rem / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
		text-underline-offset: 0.2em;
	}
	.which [aria-current] {
		background: var(--ink);
		color: #fff;
		text-decoration: none;
	}
	.frame {
		overflow: hidden;
		border: 4px solid var(--ink);
		border-radius: 0.9rem;
	}
	.page {
		container-type: inline-size;
		flex: 0 1 auto;
		min-height: 0;
		background: #fff;
	}
	.below {
		padding: 3cqi 5% 4cqi;
		border-top: 4px solid var(--ink);
		font-size: 1.9cqi;
		line-height: 1.3;
	}
	.below > b {
		font: italic 900 3.6cqi / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.below ul {
		display: flex;
		gap: 2.5cqi;
		margin: 1.6cqi 0 0;
		padding: 0;
		list-style: none;
	}
	.below li {
		width: 20cqi;
	}
	.below strong {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.below :is(img, video, i) {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		margin-bottom: 0.7cqi;
		border: 3px solid var(--ink);
		border-radius: 0.6rem;
		object-fit: cover;
	}
	.below i {
		border-style: dashed;
	}
	.picture {
		display: grid;
		place-items: center;
		align-self: center;
		width: min(100%, (var(--room) - 9rem) * 1.5);
		margin-block: auto;
		aspect-ratio: 3 / 2;
		background: #fff;
		font-weight: 700;
	}
	.picture img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: opacity 0.15s;
	}
	.picture p {
		padding: 1.5rem;
	}
	.waiting img {
		opacity: 0.35;
	}
	a.link {
		display: inline-flex;
		align-items: center;
	}
	.tabs {
		position: sticky;
		top: calc(var(--bar) + 1.6rem);
		z-index: 1;
		display: grid;
		align-self: start;
		justify-items: end;
		gap: 0.5rem;
	}
	.tabs a {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 0.2rem;
		width: 6.8rem;
		height: 5.2rem;
		border: 4px solid var(--ink);
		border-right: 0;
		border-radius: 0.9rem 0 0 0.9rem;
		background: #fff;
		font: italic 900 1rem / 1 'Girae Title', 'Girae Text', Arial, sans-serif;
		text-decoration: none;
	}
	.tabs a:hover {
		text-decoration: underline;
	}
	.tabs [aria-current] {
		width: calc(7.6rem + 4px);
		margin-right: -4px;
		background: #33e6da;
	}
	.tabs i {
		display: grid;
		place-items: center;
		height: 2.1rem;
		font-style: normal;
	}
	.tabs svg {
		width: 1.9rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.dot {
		width: 1.8rem;
		height: 1.8rem;
		border: 3px solid var(--ink);
		border-radius: 50%;
	}
	.more {
		display: none;
	}
	.list {
		padding: 1.7rem 1.6rem 3rem;
		border-left: 4px solid var(--ink);
		background: #33e6da;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1rem;
		min-height: 2.75rem;
		margin-bottom: 0.8rem;
	}
	.title {
		font-size: 2rem;
	}
	.list ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tiles,
	.fonts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.9rem;
	}
	.sticker,
	.fonts {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.tiles button {
		display: block;
		width: 100%;
		font-weight: 700;
		line-height: 1.25;
		text-align: left;
	}
	.tiles li:not(.own) b {
		display: -webkit-box;
		overflow: hidden;
		margin-top: 0.4rem;
		font-weight: 600;
		font-size: 0.875rem;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.tiles li:not(.own) img,
	.tiles :is(.own, .plain) button {
		width: 100%;
		border: 3px solid var(--ink);
		border-radius: 0.65rem;
		background: #fff;
	}
	.tiles li:not(.own) img {
		display: block;
		object-fit: cover;
	}
	.background li img {
		aspect-ratio: 2;
	}
	.profile li img {
		aspect-ratio: 3 / 2;
	}
	.sticker li:not(.own) img {
		padding: 0.7rem;
		aspect-ratio: 1;
		object-fit: contain;
		/* there are black stickers and white ones */
		background: #8b7cf0;
	}
	.plain button {
		min-height: 3.4rem;
		text-align: center;
	}
	.tiles .plain b {
		display: block;
		margin: 0;
		font-size: 1rem;
	}
	.sticker .plain {
		grid-column: 1 / -1;
	}
	.tiles [aria-pressed='true'] img,
	.plain [aria-pressed='true'] {
		outline: 5px solid var(--magenta);
	}
	.sticker li:not(.own) [aria-pressed='true'] img,
	.sticker .own [aria-pressed='true'] {
		background: var(--magenta);
		outline: 0;
	}
	.own [aria-pressed='true'] img {
		outline: 0;
	}
	form {
		margin-bottom: 1.1rem;
	}
	[type='search'] {
		width: 100%;
		min-height: 3rem;
		padding: 0 0.9rem;
		border: 3px solid var(--ink);
		border-radius: 0.7rem;
		background: #fff;
		color: var(--ink);
		font: inherit;
		font-weight: 500;
	}
	.own {
		grid-column: 1 / -1;
	}
	.tiles .own button {
		display: grid;
		align-items: center;
		grid-template-columns: auto minmax(0, 1fr);
		justify-items: start;
		gap: 1rem;
		padding: 0.7rem 0.9rem;
		font-weight: 500;
		text-align: left;
	}
	.own b {
		display: block;
	}
	.tiles .own :is(img, video, i) {
		object-fit: cover;
		width: 3.4rem;
		aspect-ratio: 5 / 7;
		border: 3px solid var(--ink);
		border-radius: 0.35rem;
	}
	.tiles .own i {
		border-style: dashed;
	}
	.colors {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 0.9rem;
	}
	.colors button {
		aspect-ratio: 1;
		border: 3px solid var(--ink);
		border-radius: 50%;
	}
	.colors [aria-pressed='true'] {
		outline: 4px solid var(--ink);
		outline-offset: 3px;
	}
	.any {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		margin-top: 1.4rem;
		cursor: pointer;
	}
	.fonts button {
		container-type: inline-size;
		display: grid;
		place-items: center;
		align-content: center;
		gap: 0.3rem;
		width: 100%;
		height: 6rem;
		overflow: hidden;
		border: 3px solid var(--ink);
		border-radius: 0.65rem;
		background: #fff;
		font-size: 0.9375rem;
		font-weight: 600;
		text-align: center;
	}
	.fonts span {
		overflow-wrap: anywhere;
	}
	.fonts [aria-pressed='true'] {
		outline: 4px solid var(--ink);
		background: var(--color);
		color: var(--on);
	}
	.none {
		padding: 1rem 0;
		font-weight: 700;
	}
	.list :global(nav) {
		padding: 1.5rem 0 0;
	}
	.other {
		display: none;
	}
	/* the heading says it, but a phone shows two things under one tab */
	.bio label {
		position: absolute;
		clip-path: inset(50%);
	}
	textarea {
		display: block;
		width: 100%;
		padding: 0.6rem 0.75rem;
		border: 3px solid var(--fg);
		border-radius: 0.7rem;
		background: var(--bg);
		color: var(--fg);
		font: inherit;
		resize: vertical;
	}
	textarea::placeholder {
		color: var(--fg);
		opacity: 0.7;
	}
	.length {
		max-width: none;
		margin-top: 0.5rem;
		font-size: 0.9375rem;
		text-align: right;
	}
	.about {
		border-top: 2px solid var(--fg);
	}
	.about li {
		display: flex;
		align-items: center;
		gap: 1rem;
		min-height: 4.4rem;
		padding: 0.6rem 0;
		border-bottom: 2px solid var(--fg);
	}
	.about div {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.about b {
		display: block;
	}
	.about :is(img, video, i),
	[type='color'] {
		flex: none;
		width: 4rem;
		height: 4rem;
		border: 3px solid var(--fg);
		border-radius: 0.55rem;
		object-fit: cover;
		object-position: 50% 20%;
	}
	.about i {
		border-style: dashed;
	}
	[type='color'] {
		min-height: 0;
		height: 2.8rem;
		margin: 0;
		padding: 0;
		overflow: hidden;
		cursor: pointer;
	}
	[type='color']::-webkit-color-swatch-wrapper {
		padding: 0;
	}
	[type='color']::-webkit-color-swatch,
	[type='color']::-moz-color-swatch {
		border: 0;
		border-radius: 0;
	}
	.unset {
		border-style: dashed;
	}
	.about label {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin: 0;
		cursor: pointer;
	}
	[type='checkbox'] {
		flex: none;
		width: 1.5rem;
		min-height: 1.5rem;
		margin: 0;
		accent-color: var(--magenta);
	}
	@media (max-width: 1100px) {
		.room {
			display: block;
		}
		.side {
			position: static;
			gap: 0.6rem;
			height: auto;
			padding: 0.8rem var(--gut) 0.9rem;
		}
		.below {
			display: none;
		}
		.which a {
			min-height: 2.5rem;
			font-size: 1.15rem;
		}
		.tabs {
			position: static;
			display: flex;
			align-items: flex-end;
			gap: 0;
			padding: 0 var(--gut);
			border-bottom: 4px solid var(--ink);
		}
		.tabs a,
		.tabs [aria-current] {
			flex: 1;
			width: auto;
			height: 2.75rem;
			margin: 0 -3px 0 0;
			border: 3px solid var(--ink);
			border-bottom: 0;
			border-radius: 0.6rem 0.6rem 0 0;
			font-size: clamp(0.75rem, 3.3vw, 1rem);
		}
		.tabs [aria-current] {
			height: 3.1rem;
			margin-bottom: -4px;
			padding-bottom: 4px;
		}
		.tabs i {
			display: none;
		}
		.list {
			min-height: 24rem;
			padding: 1.1rem var(--gut) 2.5rem;
			border: 0;
		}
		.title {
			font-size: 1.6rem;
		}
		.background {
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
		}
		.sticker {
			grid-template-columns: repeat(auto-fill, minmax(6rem, 1fr));
		}
	}
	@media (max-width: 820px) {
		/* room to see the page and the list together */
		.bar {
			flex-wrap: wrap;
			gap: 0.3rem 0.8rem;
			min-height: 2.75rem;
		}
		.which a {
			padding: 0 0.6rem;
		}
		.bar .btn {
			min-height: 2.75rem;
			padding: 0 0.8rem;
			font-size: 1.0625rem;
		}
		.side > p:not(.told) {
			position: absolute;
			clip-path: inset(50%);
		}
		.list {
			display: flex;
			flex-direction: column;
		}
		/* the tab already says it */
		h1 {
			position: absolute;
			clip-path: inset(50%);
		}
		.head {
			order: 1;
			margin: 0.8rem 0 0;
		}
	}
	/* where the page's top is one column */
	@media (max-width: 700px) {
		.page {
			width: 12rem;
			margin: 0 auto;
		}
	}
	@media (max-width: 600px) {
		.tabs .bio,
		.favoritos span:not(.more) {
			display: none;
		}
		.more {
			display: inline;
		}
		.both .other {
			display: block;
		}
		.bio label {
			position: static;
			clip-path: none;
		}
		.both .bio {
			margin-top: 1.4rem;
		}
	}
	@media (max-width: 820px) and (min-height: 700px) {
		.side {
			position: sticky;
			top: var(--bar);
			background: #ffc530;
		}
		/* the keyboard leaves no room for both */
		.room:has(textarea:focus) .side {
			position: static;
		}
	}
</style>
