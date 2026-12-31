<script lang="ts">
	import { page } from '$app/state';
	import { REPORT_REASONS, type ReportReason } from '@girae/database/reportRules';
	import { fill } from '@girae/i18n';
	import type { SiteTexts } from '#lib/i18n.ts';

	// for a message, shown again here, or for a player
	let { name, text, onreport }: { name: string; text?: string; onreport: (asked: { reason: ReportReason; block: boolean }) => void } = $props();
	const t = $derived((page.data.site as SiteTexts).notices);
	let dialog = $state<HTMLDialogElement>();
	let reason = $state<ReportReason>();
	let block = $state(true);

	export function open() {
		reason = undefined;
		block = true;
		dialog?.showModal();
	}
	const send = (e: SubmitEvent) => {
		e.preventDefault();
		if (!reason) return;
		dialog?.close();
		onreport({ reason, block });
	};
</script>

<dialog bind:this={dialog} aria-labelledby="reporting">
	<form onsubmit={send}>
		<h2 class="title" id="reporting">{fill(t.reporting.title, { name })}</h2>
		{#if text}<blockquote>{text}</blockquote>{/if}
		<fieldset>
			<legend class="sr">{t.reporting.why}</legend>
			{#each REPORT_REASONS as r (r)}<label><input type="radio" name="reason" value={r} required bind:group={reason} />{t.reporting.reasons[r]}</label>{/each}
		</fieldset>
		<label class="block"><input type="checkbox" bind:checked={block} />{fill(t.reporting.block, { name })}</label>
		<div class="row">
			<button class="btn red">{t.reporting.start}</button>
			<button class="link" type="button" onclick={() => dialog?.close()}>{t.actions.cancel}</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		width: min(31rem, calc(100vw - 2.5rem));
		font-size: 1.15rem;
	}
	.title {
		font-size: 2rem;
		overflow-wrap: anywhere;
	}
	blockquote {
		margin: 0.8rem 0 0.9rem;
		padding: 0.7rem 1rem;
		border-radius: 0.2rem 0.9rem 0.9rem 0.9rem;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 700;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	fieldset {
		margin: 0.6rem 0 0;
		padding: 0;
		border: 0;
	}
	label {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		min-height: 2.75rem;
		margin: 0;
		font-weight: 600;
	}
	.block {
		margin-top: 1rem;
		font-weight: 700;
	}
	input {
		flex: none;
		width: 1.4rem;
		min-height: 1.4rem;
		height: 1.4rem;
		margin: 0;
		accent-color: var(--magenta);
	}
</style>
