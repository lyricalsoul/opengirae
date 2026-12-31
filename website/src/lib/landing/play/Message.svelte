<script lang="ts">
	import { page } from '$app/state';
	import { hasLink, MAX_MESSAGE } from '@girae/database/reportRules';
	import { fill } from '@girae/i18n';
	import type { SiteTexts } from '#lib/i18n.ts';
	import type { PlayerPage } from '#lib/server/player/player.ts';

	// what goes with a gift
	let { text = $bindable(), name, writing }: { text: string; name: string; writing: PlayerPage['writing'] } = $props();
	const t = $derived((page.data.site as SiteTexts).player.message);
</script>

{#if writing === 'yes'}
	<label>
		<b>{t.label}</b>
		<textarea bind:value={text} maxlength={MAX_MESSAGE} rows="3" aria-describedby="message-about"></textarea>
		<small id="message-about">{#if hasLink(text)}<strong role="alert">{t.link}</strong>{/if}<span>{text.length}/{MAX_MESSAGE}</span></small>
	</label>
{:else}
	<p>{fill(t[writing], { name })}</p>
{/if}

<style>
	label {
		display: flex;
		flex-direction: column;
		width: 100%;
		margin: 0;
		padding: 0.8rem 1rem 0.6rem;
		border: 4px solid var(--ink);
		border-radius: 0.7rem;
		background: #fff;
		color: var(--ink);
	}
	label:focus-within {
		outline: 3px solid var(--ink);
		outline-offset: 2px;
	}
	b {
		font-size: 1rem;
	}
	textarea {
		width: 100%;
		min-height: var(--writing, 4rem);
		margin-top: 0.35rem;
		padding: 0;
		border: 0;
		outline: 0;
		background: none;
		color: inherit;
		font: 600 1.2rem/1.4 'Girae Text', Helvetica, Arial, sans-serif;
		resize: none;
	}
	small {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		font-weight: 600;
		font-size: 0.95rem;
	}
	small span {
		margin-left: auto;
	}
	p {
		font-weight: 600;
	}
</style>
