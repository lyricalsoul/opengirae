<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Chat from '#lib/guide/Chat.svelte';
	import Rich from '#lib/guide/Rich.svelte';
	import cardsEn from '#lib/guide/cards-en.webp';
	import cardsPt from '#lib/guide/cards-pt.webp';
	import collectionsEn from '#lib/guide/collections-en.webp';
	import collectionsPt from '#lib/guide/collections-pt.webp';
	import { guideSections, type SectionId } from '#lib/guide.ts';
	import { localized } from '#lib/i18n.ts';
	import Card from '#lib/landing/Card.svelte';
	import Reading from '#lib/landing/Reading.svelte';
	import { cardImage } from '#lib/landing/images.ts';
	import ze from '#lib/landing/art/ze.mp4?url';
	import trade from '#lib/landing/art/trade.webp';
	import tradeFrame from '#lib/landing/art/f-trade.svg?url';
	import profile from '#lib/landing/art/p4.webp';
	import profileFrame from '#lib/landing/art/f-profile.svg?url';

	const SCREENS = { pt: { cards: cardsPt, collections: collectionsPt }, en: { cards: cardsEn, collections: collectionsEn } };

	let { data } = $props();
	const t = $derived(data.site.guidePage);
	const sections = $derived(guideSections(data.guide, data.locale, data.open));
	const commands = $derived(localized('/commands', data.locale));
	const links = $derived([
		{ href: 'https://t.me/giraebot', label: data.site.header.openBot },
		{ href: commands, label: data.site.header.commands }
	]);
</script>

<Meta title={t.title} description={t.description} preview="guide" />

{#snippet picture(id: SectionId)}
	{#if id === 'draw'}
		<div class="drawn">
			<Card id={13568} name="Pato" />
			<Card id={14714} name="Mula Sem Cabeça" />
			<Card id={13675} name="Louro José" />
		</div>
	{:else if id === 'trade'}
		<div class="shot ft">
			<img class="photo" src={trade} alt={data.site.landing.trade.picture} width="1400" height="788" loading="lazy" />
			<img class="frame" src={tradeFrame} alt="" />
		</div>
	{:else if id === 'app'}
		<div class="screens">
			<img src={SCREENS[data.locale].cards} alt={t.cardsTab} width="780" height="1688" loading="lazy" />
			<img src={SCREENS[data.locale].collections} alt={t.collectionsTab} width="780" height="1688" loading="lazy" />
		</div>
	{:else if id === 'cativeiro'}
		<video src={ze} poster={cardImage(13723)} aria-label={t.customized} width="420" height="560" controls muted loop playsinline preload="none"></video>
	{:else if id === 'profile'}
		<div class="shot fp">
			<img class="photo" src={profile} alt={data.site.landing.profile.pictures[4]} width="1000" height="667" loading="lazy" />
			<img class="frame" src={profileFrame} alt="" />
		</div>
	{/if}
{/snippet}

<Reading heading={t.heading} {links}>
	{#snippet intro()}<Rich text={t.intro} {commands} />{/snippet}
	{#snippet aside()}
		<nav aria-label={t.sections}>
			{#each sections as { id, title } (id)}<a href="#{id}">{title}</a>{/each}
		</nav>
	{/snippet}
	{#each sections as { id, title, before, steps, tabs, after, chat } (id)}
		<section {id}>
			<h2>{title}</h2>
			{#each before as text (text)}<p><Rich {text} {commands} /></p>{/each}
			{#if chat}<Chat {...chat} />{/if}
			{#if steps.length}
				<ol>
					{#each steps as text (text)}<li><Rich {text} {commands} /></li>{/each}
				</ol>
			{/if}
			{#if tabs.length}
				<dl>
					{#each tabs as { command, name, text } (command)}
						<dt>{name} <Rich text="/{command}" {commands} /></dt>
						<dd>{text}</dd>
					{/each}
				</dl>
			{/if}
			{@render picture(id)}
			{#each after as text (text)}<p><Rich {text} {commands} /></p>{/each}
		</section>
	{/each}
	<p><a href={commands}>{t.allCommands}</a></p>
</Reading>

<style>
	section > p,
	li,
	dd {
		max-width: 38rem;
	}
	section > p + p {
		margin-top: 1rem;
	}
	ol {
		margin: 1.75rem 0;
		padding-left: 1.5rem;
	}
	li {
		padding-left: 0.4rem;
	}
	li + li {
		margin-top: 0.75rem;
	}
	li::marker {
		font-weight: 900;
	}
	dl {
		margin-top: 1.5rem;
	}
	dt {
		font-weight: 800;
	}
	dd {
		margin: 0.15rem 0 1.25rem;
	}
	.drawn {
		display: flex;
		gap: 1rem;
		max-width: 30rem;
		margin: 2rem 0 1.25rem;
	}
	.drawn > :global(.card) {
		flex: 1;
	}
	.shot {
		max-width: 38rem;
		margin: 2rem 0;
	}
	video {
		width: min(100%, 15rem);
		height: auto;
		margin-top: 1.75rem;
		border: 4px solid var(--ink);
	}
	.screens {
		display: flex;
		gap: 1.25rem;
		max-width: 38rem;
		margin-top: 1.75rem;
	}
	.screens img {
		width: calc(50% - 0.625rem);
		border: 4px solid var(--ink);
		border-radius: 1.6rem;
	}
</style>
