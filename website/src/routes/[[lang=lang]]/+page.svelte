<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import button from '#lib/landing/art/btn.svg?url';
	import buttonYellow from '#lib/landing/art/btn-yellow.svg?url';
	import collectionPt from '#lib/landing/art/web-collection-pt.webp';
	import collectionEn from '#lib/landing/art/web-collection-en.webp';
	import drawnPt from '#lib/landing/art/web-drawn-pt.webp';
	import drawnEn from '#lib/landing/art/web-drawn-en.webp';
	import tradeFrame from '#lib/landing/art/f-trade.svg?url';
	import profileFrame from '#lib/landing/art/f-profile.svg?url';
	import trade from '#lib/landing/art/trade.webp';
	import profileBlack from '#lib/landing/art/p0.webp';
	import profileOrange from '#lib/landing/art/p1.webp';
	import profileBlue from '#lib/landing/art/p2.webp';
	import profilePurple from '#lib/landing/art/p3.webp';
	import profilePink from '#lib/landing/art/p4.webp';
	import Card from '#lib/landing/Card.svelte';
	import Header from '#lib/landing/Header.svelte';
	import London from '#lib/landing/London.svelte';
	import Machine from '#lib/landing/Machine.svelte';
	import Merge from '#lib/landing/Merge.svelte';
	import Lettering from '#lib/landing/Lettering.svelte';
	import { TOPICS } from '#lib/landing/cards.ts';
	import { lettering } from '#lib/landing/lettering.ts';
	import { localized } from '#lib/i18n.ts';

	let { data } = $props();
	const t = $derived(data.site.landing);
	const topics = $derived(TOPICS.map((topic, i) => ({ ...topic, ...t.topics[i]!, drawing: lettering(t.topics[i]!.word) })));

	const links = $derived([
		{ href: localized('/guia', data.locale), label: data.site.header.guide },
		{ href: localized('/commands', data.locale), label: data.site.header.commands }
	]);

	const BOT = 'https://t.me/giraebot';
	const CHANNEL = 'https://t.me/canalgirae';
	const TWITTER = 'https://x.com/giraebot';
	const SCREENS = { pt: [collectionPt, drawnPt], en: [collectionEn, drawnEn] };
	const PROFILES = [profileBlack, profileOrange, profileBlue, profilePurple, profilePink];
	let topic = $state(5);
	let spots = $state([0, 1, 2, 3, 4]);

	function bringForward(i: number) {
		const front = spots.indexOf(0);
		[spots[front], spots[i]] = [spots[i]!, spots[front]!];
	}
</script>

<Meta title="giraê" description={t.description} preview="home" />

<div>
	<Header {links} />
	<main>
		<section class="hero">
			<div>
				<h1 class="ink"><Lettering text={t.hero.heading} /></h1>
				<p>{t.hero.text}</p>
				<div class="ctas">
					<a class="cta" href={BOT}><img src={button} alt="" /><span>{t.hero.button}</span></a>
					<a class="cta" href="#web"><img src={buttonYellow} alt="" /><span>{t.soon.button}</span></a>
				</div>
			</div>
			<Machine text={t.machine} />
		</section>

		<section class="soon" id="web">
			<div>
				<h2><Lettering text={t.soon.heading} /></h2>
				<p>{t.soon.text}</p>
				<p>
					{t.soon.news}
					<a href={CHANNEL}>{t.end.channel}</a>
					<a href={TWITTER}>{t.soon.twitter}</a>
				</p>
			</div>
			<div class="phones">
				{#each SCREENS[data.locale] as src, i (src)}
					<img {src} alt={[t.soon.collection, t.soon.drawn][i]} width="640" height="1256" loading="lazy" />
				{/each}
			</div>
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
			{#each links as { href, label } (href)}<a {href}>{label}</a>{/each}
			<a href={CHANNEL}>{t.end.channel}</a>
			<a href={TWITTER}>{t.end.twitter}</a>
			<a href="https://github.com/lyricalsoul/opengirae">{t.end.source}</a>
			<a href={localized('/privacy', data.locale)} data-sveltekit-reload>{t.end.privacy}</a>
		</nav>
	</footer>
</div>
