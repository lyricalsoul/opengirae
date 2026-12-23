<script lang="ts">
	import { page } from '$app/state';
	import button from '$lib/landing/art/btn.svg?url';
	import titleHero from '$lib/landing/art/h-hero.svg?url';
	import titleCards from '$lib/landing/art/c0.svg?url';
	import titleCaptivity from '$lib/landing/art/h-cat.svg?url';
	import titleTrade from '$lib/landing/art/h-trade.svg?url';
	import titleProfile from '$lib/landing/art/h-show.svg?url';
	import titleEnd from '$lib/landing/art/h-end.svg?url';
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
	import { TOPICS } from '$lib/landing/cards';

	const words = import.meta.glob<string>('$lib/landing/art/c[1-7].svg', { eager: true, query: '?url&no-inline', import: 'default' });
	const wordUrls = Object.keys(words).sort().map((path) => words[path]!);

	const BOT = 'https://t.me/giraebot';
	const DESCRIPTION = 'Bot de Telegram para girar, colecionar e trocar cards.';
	const PROFILES = [
		{ src: profileBlack, alt: 'Perfil preto da pessoa que criou a bot, com a Amy Winehouse como card favorito e uma música tocando' },
		{ src: profileOrange, alt: 'Perfil laranja' },
		{ src: profileBlue, alt: 'Perfil azul' },
		{ src: profilePurple, alt: 'Perfil roxo' },
		{ src: profilePink, alt: 'Perfil rosa' }
	];
	let topic = $state(5);
	let spots = $state([0, 1, 2, 3, 4]);

	function bringForward(i: number) {
		const front = spots.indexOf(0);
		[spots[front], spots[i]] = [spots[i]!, spots[front]!];
	}
</script>

<svelte:head>
	<title>giraê</title>
	<meta name="description" content={DESCRIPTION} />
	<meta property="og:title" content="giraê" />
	<meta property="og:description" content={DESCRIPTION} />
	<meta property="og:image" content="{page.url.origin}/og.jpg" />
	<meta property="og:url" content="{page.url.origin}/" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<div lang="pt-BR">
	<Header link={{ href: '/commands', label: 'Comandos' }} />
	<main>
		<section class="hero">
			<div>
				<h1 class="ink"><img src={titleHero} alt="Puxe a alavanca." width="1594" height="669" /></h1>
				<p>A Giraê é uma bot de colecionar cards no Telegram. Tem mais de 26 mil, e um deles é o Louro José.</p>
				<a class="cta" href={BOT}><img src={button} alt="" /><span>Girar no Telegram</span></a>
			</div>
			<Machine />
		</section>

		<section class="cards">
			<div class="pick">
				<h2 class="say">
					<img src={titleCards} alt="Tem card de" width="989" height="206" />
					{#each TOPICS as { label, viewBox }, i (label)}
						<button aria-label={label} aria-pressed={topic === i} onclick={() => (topic = i)}>
							<svg {viewBox} aria-hidden="true"><use href="{wordUrls[i]}#word" /></svg>
						</button>
					{/each}
				</h2>
				<figure aria-live="polite">
					<div class="fan">
						{#each TOPICS[topic]!.cards as { id, name } (id)}<Card {id} {name} />{/each}
					</div>
					<figcaption>{TOPICS[topic]!.note}</figcaption>
				</figure>
			</div>
		</section>

		<Merge>
			<h2 class="ink"><img src={titleCaptivity} alt="Junte 5 Zé Gotinhas." width="1559" height="535" /></h2>
			<p>Cinco cópias de um card lendário abrem um cativeiro, e aí você troca a foto por um vídeo. Raro pede 15 e comum pede 30.</p>
			<p>Tem gente com mais de mil Hamlets.</p>
		</Merge>

		<section class="show trade">
			<h2 class="ink"><img src={titleTrade} alt="Dou três na Amy." width="1069" height="535" /></h2>
			<div class="shot ft">
				<img class="photo" src={trade} alt="Tela de troca da Giraê: três cards de um lado, a Amy Winehouse do outro" width="1400" height="788" loading="lazy" />
				<img class="frame" src={tradeFrame} alt="" />
			</div>
			<p>Cada um põe até três cards na mesa. A troca só acontece quando vocês dois confirmam.</p>
		</section>

		<section class="show profile">
			<h2 class="ink"><img src={titleProfile} alt="Capricha no perfil." width="1178" height="535" /></h2>
			<p>Escolha a cor, o fundo, o sticker e o card favorito. Se puser uma música, o perfil vira vídeo e ela toca.</p>
			<div class="wall">
				{#each PROFILES as { src, alt }, i (src)}
					<button class="shot fp" data-at={spots[i]} onclick={() => bringForward(i)}>
						<img class="photo" {src} {alt} width="1000" height="667" loading="lazy" />
						<img class="frame" src={profileFrame} alt="" />
					</button>
				{/each}
			</div>
		</section>
	</main>
	<footer>
		<div>
			<h2 class="ink"><img src={titleEnd} alt="Gira aê." width="1245" height="411" /></h2>
			<p>O pessoal já deu mais de 2,8 milhões de giros, fez 117 mil trocas e gastou 14 milhões de moedas em leilão. Só falta você.</p>
			<a class="cta" href={BOT}><img src={button} alt="" /><span>Abrir a Giraê</span></a>
		</div>
		<London />
		<!-- a full page load, so this page's styles don't follow the visitor to the privacy policy -->
		<nav aria-label="Links">
			<a href="/commands">Comandos</a>
			<a href="https://t.me/canalgirae">Canal no Telegram</a>
			<a href="https://github.com/lyricalsoul/opengirae">Código-fonte</a>
			<a href="/privacy" data-sveltekit-reload>Privacidade</a>
		</nav>
	</footer>
</div>
