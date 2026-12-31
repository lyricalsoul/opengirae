<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { ProfilePage } from '#lib/server/player/profile.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import PageTop from './PageTop.svelte';
	import { thumbOf } from './keys';

	// not `mine`: girae.io/@name, for anyone, so there is nothing to edit and nowhere to go
	let { shown, name, face = page.data.purse?.face, handle, mine = true, children }: { shown: ProfilePage; name: string; face?: string | null; handle?: string | null; mine?: boolean; children?: Snippet } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.profile);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const editor = $derived(localized('/beta/perfil/editar', locale));

	// one that is up there on the page isn't repeated
	const cardOnTop = $derived(!!shown.favorites.card && shown.look.stickers.some((s) => s.id === 'card'));
	const favorites = $derived(([...(cardOnTop ? [] : ['card' as const]), ...(shown.discoteca ? (['album', 'song'] as const) : [])]).map((kind) => ({ kind, is: shown.favorites[kind] })).filter((f) => mine || f.is));

	// the same picture as /profile's
	let picture = $state.raw<{ url?: string }>();
	$effect(() => {
		if (!mine) return;
		const { album, song } = shown.favorites;
		let stale = false;
		telegramTrpc.telegram.inventory.render.query({ favoriteAlbumId: album?.id ?? null, favoriteSongId: song?.id ?? null })
			.then((made) => made?.url, () => undefined)
			.then((url) => { if (!stale) picture = { url }; });
		return () => { stale = true; };
	});

</script>

<PageTop {name} {face} {handle} bio={shown.bio} look={shown.look} card={shown.favorites.card} numbers={{ ...shown, completed: shown.completed.total }} />
{@render children?.()}

{#if mine || favorites.length}<div class={['both', { alone: !mine }]}>
	{#if mine}<div class="edit">
		<a class="btn" href={editor}>{t.edit}</a>
		<a class="btn gear" href={localized('/beta/perfil/configuracoes', locale)} aria-label={t.settings.title}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h8M18 7h2M4 17h2M12 17h8" /><circle cx="15" cy="7" r="3" /><circle cx="9" cy="17" r="3" /></svg></a>
	</div>{/if}
	{#if favorites.length}
		<section class="favorites">
			<h2 class="title">{t.favorites}</h2>
			<ul>
				{#each favorites as { kind, is } (kind)}
					<li>
						{#if is}
							{#if is.imageUrl?.endsWith('.mp4')}<video src={is.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if is.imageUrl}<img src={thumbOf(is.imageUrl)} alt="" />{:else}<i>{is.name}</i>{/if}
							<b>{is.name}</b>{t.favorite[kind]}
						{:else}
							<a href="{editor}?ver=favoritos&escolher={kind}"><i>{t.pick}</i>{t.favorite[kind]}</a>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if mine}<section>
		<h2 class="title">{t.card.title}</h2>
		<div class="card-too">
			<div class="picture" aria-busy={!picture}>
				{#if picture?.url}<img src={picture.url} alt={fill(t.picture, { name })} />
				{:else if picture}<p>{t.noPicture}</p>{/if}
			</div>
			<div>
				<p>{t.card.about}</p>
				<a class="link" href="{editor}?ver=card-visual">{t.card.edit}</a>
			</div>
		</div>
	</section>{/if}
</div>{/if}

{#if mine || shown.completed.total}<section class="band completed">
	{#if shown.completed.total}
		<div class="head">
			<h2 class="title">{fill(plural(locale, t.completed, shown.completed.total), { count: num(shown.completed.total) })}</h2>
			{#if mine && shown.completed.total > shown.completed.rows.length}<a class="link" href="{localized('/beta/cards', locale)}?completas=1">{t.seeAll}</a>{/if}
		</div>
		<ul>
			{#each shown.completed.rows as c (c.id)}
				<li><svelte:element this={mine ? 'a' : 'span'} href={mine ? localized(`/beta/cards/${c.id}`, locale) : undefined}>
					{#if c.imageUrl?.endsWith('.mp4')}<video src={c.imageUrl} muted autoplay loop playsinline disablepictureinpicture aria-hidden="true"></video>{:else if c.imageUrl}<img src={thumbOf(c.imageUrl)} alt="" loading="lazy" />{:else}<i></i>{/if}
					<b>{c.name}</b>
				</svelte:element></li>
			{/each}
		</ul>
	{:else}
		<div class="head">
			<h2 class="title">{t.noneCompleted}</h2>
			<a class="link" href={localized('/beta/cards', locale)}>{t.closest}</a>
		</div>
	{/if}
</section>{/if}

<style>
	.edit {
		position: absolute;
		top: 1.6rem;
		right: var(--gut);
		display: flex;
		gap: 0.6rem;
	}
	.gear {
		padding: 0 0.8rem;
	}
	.gear svg {
		width: 1.5rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.6;
		stroke-linecap: round;
	}
	.both {
		position: relative;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 2.5rem 4rem;
		padding: 2.4rem var(--gut) 3rem;
		border-top: 4px solid var(--ink);
	}
	.alone {
		grid-template-columns: minmax(0, 1fr);
	}
	.alone ul {
		max-width: 44rem;
	}
	.card-too {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		gap: 1.5rem;
		margin-top: 1.1rem;
	}
	.card-too .link {
		display: inline-flex;
		align-items: center;
	}
	.picture {
		display: grid;
		place-items: center;
		aspect-ratio: 3 / 2;
		overflow: hidden;
		border: 4px solid var(--ink);
		border-radius: 0.9rem;
		background: #fff;
		color: var(--ink);
		font-weight: 700;
	}
	.picture img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.picture p {
		padding: 1.5rem;
	}
	.band {
		padding: 2rem var(--gut) 2.4rem;
		border-top: 4px solid var(--ink);
		color: var(--ink);
	}
	.completed {
		background: #33e6da;
	}
	.title {
		font-size: clamp(1.7rem, 3vw, 2.5rem);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 1.5rem;
	}
	.head .link {
		display: inline-flex;
		align-items: center;
	}
	ul {
		display: grid;
		gap: 1.4rem;
		margin-top: 1.1rem;
		padding: 0;
		list-style: none;
	}
	.favorites ul {
		grid-template-columns: repeat(3, minmax(0, 1fr));
		font-weight: 600;
	}
	.completed ul {
		grid-template-columns: repeat(6, minmax(0, 1fr));
	}
	li :is(a, span) {
		display: block;
		text-decoration: none;
	}
	li a:hover {
		text-decoration: underline;
	}
	li :is(img, video, i) {
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 1;
		border: 4px solid var(--ink);
		border-radius: 0.7rem;
		background: #fff;
		color: var(--ink);
		object-fit: cover;
		object-position: 50% 20%;
		font-style: normal;
		font-weight: 800;
		text-align: center;
	}
	.favorites a i {
		border-style: dashed;
		margin-bottom: 0.5rem;
		border-color: var(--fg);
		background: none;
		color: var(--fg);
	}
	.completed li :is(img, video, i) {
		aspect-ratio: 3 / 2;
	}
	li b {
		display: block;
		margin-top: 0.5rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	@media (max-width: 820px) {
		.edit {
			top: 1rem;
			gap: 0.4rem;
		}
		.edit .btn {
			min-height: 2.75rem;
			padding: 0 0.8rem;
			font-size: 1.0625rem;
		}
		.both {
			grid-template-columns: minmax(0, 1fr);
			padding-block: 1.4rem 1.8rem;
		}
		.card-too {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.7rem;
		}
		.band {
			padding: 1.4rem var(--gut) 1.7rem;
		}
		.favorites ul {
			gap: 0.8rem;
		}
		.completed ul {
			display: flex;
			gap: 0.9rem;
			margin-right: calc(-1 * var(--gut));
			padding-right: var(--gut);
			overflow-x: auto;
		}
		.completed li {
			flex: none;
			width: 9rem;
		}
	}
	/* no room beside the heading */
	@media (max-width: 385px) {
		.edit {
			position: static;
		}
	}
</style>
