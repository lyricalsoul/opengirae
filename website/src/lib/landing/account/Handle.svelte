<script lang="ts">
	import { page } from '$app/state';
	import { fill } from '@girae/i18n';
	import { cleanHandle, HANDLE_LENGTH, handleProblem } from '@girae/database/handleRules';
	import type { SiteTexts } from '#lib/i18n.ts';

	// `others`: it's taken, and these are free. `look` gives undefined when there was no answer
	type Found = { handle: string; others?: string[] };
	let { value = $bindable(), found = $bindable(), problem, look }: { value: string; found?: Found; problem: string; look: (handle: string) => Promise<Found | undefined> } = $props();

	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.account);
	const wanted = $derived(cleanHandle(value));
	// too short is only said when they try to go on: everyone is too short at first
	const wrong = $derived(handleProblem(wanted));
	const known = $derived(found?.handle === wanted ? found : undefined);
	const refusal = $derived(
		problem || (wrong && (wrong !== 'length' || wanted.length > HANDLE_LENGTH.max) ? site.profile.settings.handleProblems[wrong] : known?.others ? fill(t.handleTaken, { handle: wanted }) : '')
	);

	$effect(() => {
		const handle = wanted;
		if (wrong || known) return;
		const timer = setTimeout(async () => {
			const answer = await look(handle);
			// they may have typed more since
			if (answer && handle === wanted) found = answer;
		}, 350);
		return () => clearTimeout(timer);
	});
</script>

<label for="handle">{t.yourHandle}</label>
<div class={{ refused: !!refusal }} style:--letters={Math.max(8, value.length + 1)}>
	<span aria-hidden="true">@</span>
	<input id="handle" bind:value={() => value, (typed) => (value = typed.replace(/^\s*@/, ''))} maxlength={HANDLE_LENGTH.max + 1} autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-invalid={!!refusal} aria-describedby="handle-state" />
</div>
<p id="handle-state" class={{ refused: !!refusal }} role="status">
	{#if refusal}{refusal}{:else if known}
		<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 11l5 5L17 5" fill="none" stroke="currentColor" stroke-width="4" /></svg>{fill(t.handleFree, { handle: wanted })}
	{/if}
</p>
{#if known?.others?.length}
	<ul>
		{#each known.others as other (other)}<li><button type="button" onclick={() => ((value = other), (found = { handle: other }))}>@{other}</button></li>{/each}
	</ul>
{/if}

<style>
	label {
		font-weight: 700;
		font-size: 1rem;
	}
	div {
		display: flex;
		align-items: baseline;
		width: 100%;
		margin-top: -0.6rem;
		border-bottom: 6px solid var(--ink);
		container-type: inline-size;
	}
	div:focus-within {
		border-color: var(--magenta);
	}
	div.refused {
		border-color: #8f0040;
	}
	/* long names get smaller, so the whole @ is always seen */
	span,
	input {
		font-family: inherit;
		font-weight: 900;
		font-size: clamp(1.25rem, calc(150cqw / var(--letters)), 3.75rem);
		letter-spacing: -0.04em;
		line-height: 1.3;
	}
	span {
		color: #c4005c;
	}
	input {
		flex: 1;
		min-width: 0;
		padding: 0;
		border: 0;
		outline: none;
		background: none;
		color: var(--ink);
	}
	p {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: 1.6em;
		margin: 0;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
	p.refused {
		color: #8f0040;
	}
	svg {
		flex: none;
		width: 1rem;
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0 1.25rem;
		margin: -0.75rem 0 0;
		padding: 0;
		list-style: none;
	}
	button {
		min-height: 2.75rem;
		font-weight: 800;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
</style>
