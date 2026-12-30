<script lang="ts">
	import { fill } from '@girae/i18n';
	import Meta from '#lib/Meta.svelte';
	import Reading from '#lib/landing/Reading.svelte';
	import { commandGroups, searchCommands } from '#lib/commands.ts';
	import { localized } from '#lib/i18n.ts';

	let { data } = $props();
	const t = $derived(data.site.commandsPage);
	const all = $derived(commandGroups(data.commands));
	let query = $state('');
	const groups = $derived(searchCommands(all, query));
	const links = $derived([
		{ href: 'https://t.me/giraebot', label: data.site.header.openBot },
		{ href: localized('/guia', data.locale), label: data.site.header.guide }
	]);
</script>

<Meta title={t.title} description={t.description} preview="commands" />

<Reading heading={t.heading} {links}>
	{#snippet intro()}
		{#each t.how.split(/(\{required\}|\{optional\})/) as piece, i (i)}{#if piece === '{required}'}<b class="required">{t.required}</b
				>{:else if piece === '{optional}'}<b class="optional">{t.optional}</b>{:else}{piece}{/if}{/each}
	{/snippet}
	{#snippet aside()}
		<label for="search">{t.search}</label>
		<input id="search" type="search" bind:value={query} placeholder={t.searchExample} autocomplete="off" />
		<nav aria-label={t.categories}>
			{#each groups as { id, title } (id)}<a href="#grupo-{id}">{title}</a>{/each}
		</nav>
	{/snippet}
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
							<p class="more also">{fill(t.also, { names: aliases.map((a) => `/${a}`).join(', ') })}</p>
						{/if}
					</div>
				</article>
			{/each}
		</section>
	{/each}
	<p role="status">{groups.length ? '' : t.noResults}</p>
</Reading>

<style>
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
	nav {
		margin-top: 1.25rem;
	}
	@media (max-width: 820px) {
		article {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
