<script lang="ts">
	import Header from '$lib/landing/Header.svelte';
	import title from '$lib/landing/art/h-commands.svg?url';
	import { commandGroups, searchCommands } from '$lib/commands';
	import * as texts from '@girae/i18n/pt/commands/index';

	const all = commandGroups(texts);

	let query = $state('');
	const groups = $derived(searchCommands(all, query));
</script>

<svelte:head>
	<title>Comandos da Giraê</title>
	<meta name="description" content="Todos os comandos da Giraê e como usar cada um." />
</svelte:head>

<div class="page" lang="pt-BR">
	<Header link={{ href: 'https://t.me/giraebot', label: 'Abrir a bot' }} />
	<main>
		<h1 class="ink"><img src={title} alt="Comandos." width="1752" height="411" /></h1>
		<p class="how">
			Mande o comando no chat com a Giraê ou em um grupo com ela. Troque <b class="required">&lt;isto&gt;</b> pelo que o comando pede e, se
			quiser, preencha também o que está entre <b class="optional">[colchetes]</b>. Os sinais ficam de fora.
		</p>
		<div class="columns">
			<aside>
				<label for="search">Procurar comando</label>
				<input id="search" type="search" bind:value={query} placeholder="troca, leilão, /wish" autocomplete="off" />
				<nav aria-label="Categorias">
					{#each groups as { id, title } (id)}<a href="#grupo-{id}">{title}</a>{/each}
				</nav>
			</aside>
			<div>
				{#each groups as group (group.id)}
					<section id="grupo-{group.id}">
						<h2>{group.title}</h2>
						{#each group.commands as { name, command, fields, note, description, aliases, subs } (name)}
							<article id={name}>
								<h3>
									<a href="#{name}">{command}</a>
									{#each fields as { text, optional }, i (i)}<span class={optional ? 'optional' : 'required'}>{text}</span>{' '}{/each}
								</h3>
								<div>
									<p>{description}</p>
									{#if note}<p class="more note">{note}.</p>{/if}
									{#each subs as sub (sub.usage)}
										<p class="more"><b class="command">{sub.usage}</b> {sub.description}</p>
									{/each}
									{#if aliases.length}
										<p class="more also">Também: {aliases.map((a) => `/${a}`).join(', ')}</p>
									{/if}
								</div>
							</article>
						{/each}
					</section>
				{/each}
				<p role="status">{groups.length ? '' : 'Nenhum comando com esse nome. Tente outra palavra.'}</p>
			</div>
		</div>
	</main>
</div>

<style>
	/* darker or lighter than the palette so small text stays readable on each background */
	.page {
		--command: #c2005c;
		--required: #1f49c9;
		--optional: #8a4b00;
	}
	:global([data-theme='dark']) .page {
		--command: #ff6fae;
		--required: var(--cyan);
		--optional: var(--yellow);
	}
	.required {
		color: var(--required);
	}
	.optional {
		color: var(--optional);
	}
	.command,
	h3 a {
		color: var(--command);
	}
	main {
		max-width: 76rem;
		margin: 0 auto;
		padding: 8.5rem clamp(1.25rem, 4vw, 4rem) 6rem;
		overflow: visible;
	}
	h1 {
		width: min(100%, 34rem);
	}
	.how {
		max-width: 36rem;
		margin: 1.25rem 0 3.5rem;
	}
	.columns {
		display: grid;
		grid-template-columns: 15rem minmax(0, 1fr);
		gap: 3rem 4rem;
		align-items: start;
	}
	aside {
		position: sticky;
		top: 2rem;
	}
	label {
		display: block;
		margin-bottom: 0.4rem;
		font-weight: 700;
		font-size: 1rem;
	}
	input {
		width: 100%;
		padding: 0.6rem 0.8rem;
		border: 3px solid var(--fg);
		border-radius: 0.5rem;
		background: var(--bg);
		color: var(--fg);
		font: inherit;
	}
	input::placeholder {
		color: color-mix(in srgb, var(--fg) 65%, var(--bg));
	}
	aside nav {
		display: grid;
		margin-top: 1.25rem;
	}
	aside nav a {
		padding: 0.3rem 0;
		text-decoration: none;
	}
	aside nav a:hover {
		text-decoration: underline;
	}
	section {
		margin-bottom: 4rem;
		scroll-margin-top: 1.5rem;
	}
	h2 {
		width: fit-content;
		margin-bottom: 1rem;
		padding: 0.15em 0.4em 0.2em;
		background: var(--magenta);
		color: var(--ink);
		font-weight: 900;
		font-size: 2rem;
		line-height: 1.1;
		letter-spacing: -0.02em;
	}
	article {
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
		gap: 0.25rem 2rem;
		padding: 1rem 0.75rem;
		border-top: 2px solid color-mix(in srgb, var(--fg) 18%, var(--bg));
		scroll-margin-top: 1.5rem;
	}
	article:target {
		background: color-mix(in srgb, var(--yellow) 22%, var(--bg));
	}
	.also {
		color: color-mix(in srgb, var(--fg) 70%, var(--bg));
	}
	h3 {
		font-weight: 500;
		font-size: inherit;
		overflow-wrap: anywhere;
	}
	h3 a {
		font-weight: 800;
		text-decoration: none;
	}
	h3 a:hover {
		text-decoration: underline;
	}
	.more {
		margin-top: 0.3rem;
		font-size: 1rem;
	}
	.note::first-letter {
		text-transform: uppercase;
	}
	@media (max-width: 820px) {
		main {
			padding-top: 6.5rem;
		}
		.how {
			margin-bottom: 2rem;
		}
		.columns,
		article {
			grid-template-columns: minmax(0, 1fr);
		}
		aside {
			position: static;
		}
		aside nav {
			display: flex;
			flex-wrap: wrap;
			gap: 0.25rem 1.25rem;
		}
	}
</style>
