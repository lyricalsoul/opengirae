<script lang="ts">
	import { page } from '$app/state';
	import button from '$lib/landing/art/btn.svg?url';
	import tradeFrame from '$lib/landing/art/f-trade.svg?url';
	import profileFrame from '$lib/landing/art/f-profile.svg?url';
	import trade from '$lib/landing/art/trade.webp';
	import profileBlack from '$lib/landing/art/p0.webp';
	import profileOrange from '$lib/landing/art/p1.webp';
	import profileBlue from '$lib/landing/art/p2.webp';
	import profilePurple from '$lib/landing/art/p3.webp';
	import profilePink from '$lib/landing/art/p4.webp';
	import Card from '$lib/landing/Card.svelte';
	import Header from '$lib/landing/Header.svelte';
	import London from '$lib/landing/London.svelte';
	import Machine from '$lib/landing/Machine.svelte';
	import Merge from '$lib/landing/Merge.svelte';
	import Lettering from '$lib/landing/Lettering.svelte';
	import { TOPICS } from '$lib/landing/cards';
	import { lettering } from '$lib/landing/lettering';
	import { localized } from '$lib/i18n';

	let { data } = $props();
	const t = $derived(data.site.landing);
	const topics = $derived(TOPICS.map((topic, i) => ({ ...topic, ...t.topics[i]!, drawing: lettering(t.topics[i]!.word) })));

	const BOT = 'https://t.me/giraebot';
	const PROFILES = [profileBlack, profileOrange, profileBlue, profilePurple, profilePink];
	let topic = $state(5);
	let spots = $state([0, 1, 2, 3, 4]);

	function bringForward(i: number) {
		const front = spots.indexOf(0);
		[spots[front], spots[i]] = [spots[i]!, spots[front]!];
	}
</script>

<svelte:head>
	<title>giraê</title>
	<meta name="description" content={t.description} />
	<meta property="og:title" content="giraê" />
	<meta property="og:description" content={t.description} />
	<meta property="og:image" content="{page.url.origin}/og.jpg" />
	<meta property="og:url" content="{page.url.origin}{page.url.pathname}" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<div>
	<Header link={{ href: localized('/commands', data.locale), label: data.site.header.commands }} />
	<main>
		<section class="hero">
			<div>
				<h1 class="ink"><Lettering text={t.hero.heading} /></h1>
				<p>{t.hero.text}</p>
				<a class="cta" href={BOT}><img src={button} alt="" /><span>{t.hero.button}</span></a>
			</div>
			<Machine text={t.machine} />
		</section>

		<section class="cards">
			<div class="pick">
				<h2 class="say">
					<Lettering text={t.cardsOf} />
					{#each topics as { label, drawing }, i (label)}
						<button aria-label={label} aria-pressed={topic === i} onclick={() => (topic = i)}>
							<svg viewBox={drawing.viewBox} aria-hidden="true"><use href="{drawing.src}#word" /></svg>
						</button>
					{/each}
				</h2>
				<figure aria-live="polite">
					<div class="fan">
						{#each topics[topic]!.cards as { id, name } (id)}<Card {id} {name} />{/each}
					</div>
					<figcaption>{topics[topic]!.note}</figcaption>
				</figure>
			</div>
		</section>

		<Merge text={t.captivity}>
			<h2 class="ink"><Lettering text={t.captivity.heading} /></h2>
			<p>{t.captivity.how}</p>
			<p>{t.captivity.hamlets}</p>
		</Merge>

		<section class="show trade">
			<h2 class="ink"><Lettering text={t.trade.heading} /></h2>
			<div class="shot ft">
				<img class="photo" src={trade} alt={t.trade.picture} width="1400" height="788" loading="lazy" />
				<img class="frame" src={tradeFrame} alt="" />
			</div>
			<p>{t.trade.how}</p>
		</section>

		<section class="show profile">
			<h2 class="ink"><Lettering text={t.profile.heading} /></h2>
			<p>{t.profile.how}</p>
			<div class="wall">
				{#each PROFILES as src, i (src)}
					<button class="shot fp" data-at={spots[i]} onclick={() => bringForward(i)}>
						<img class="photo" {src} alt={t.profile.pictures[i]} width="1000" height="667" loading="lazy" />
						<img class="frame" src={profileFrame} alt="" />
					</button>
				{/each}
			</div>
		</section>
	</main>
	<footer>
		<div>
			<h2 class="ink"><Lettering text={t.end.heading} /></h2>
			<p>{t.end.text}</p>
			<a class="cta" href={BOT}><img src={button} alt="" /><span>{t.end.button}</span></a>
		</div>
		<London text={t.bus} />
		<!-- a full page load, so this page's styles don't follow the visitor to the privacy policy -->
		<nav aria-label={t.end.links}>
			<a href={localized('/commands', data.locale)}>{data.site.header.commands}</a>
			<a href="https://t.me/canalgirae">{t.end.channel}</a>
			<a href="https://github.com/lyricalsoul/opengirae">{t.end.source}</a>
			<a href={localized('/privacy', data.locale)} data-sveltekit-reload>{t.end.privacy}</a>
		</nav>
	</footer>
</div>
