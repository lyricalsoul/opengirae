<script lang="ts">
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Pages from '../Pages.svelte';
	import Desk from './Desk.svelte';
	import { deals, namesOf } from './items.svelte';
	import Lines from './Lines.svelte';
	import Pair from './Pair.svelte';
	import Table from './Table.svelte';

	let { shown }: { shown: View<'offers'> } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);

	const base = $derived(localized('/beta/mercado/propostas', locale));
	const to = (params: Record<string, string | number | undefined>) => {
		const query = new URLSearchParams({ ...(shown.box === 'sent' && { caixa: 'enviadas' }), ...(shown.page > 1 && { pagina: String(shown.page) }) });
		for (const [name, value] of Object.entries(params)) if (value !== undefined) query.set(name, String(value));
		return query.size ? `${base}?${query}` : base;
	};
	type Row = (typeof shown.rows)[number];
	const isWaiting = (row: { status: string }) => row.status === 'waiting';
	const about = (row: Row) => (!isWaiting(row) || shown.box === 'sent' ? t.status[row.status] : row.kind === 'match' ? t.about.match : row.previousOfferId ? t.about.counter : t.about.offer);

	const open = $derived(shown.open);
	const missing = $derived(open?.mine.filter((i) => i.owned < i.count) ?? []);
	const mineAbout = $derived.by(() => {
		if (!open) return '';
		const names = namesOf(open.mine, t.and);
		if (!isWaiting(open)) return names;
		if (missing.length) return `${names}. ${fill(t.youLack, { name: namesOf(missing, t.and) })}`;
		return open.mine.length === 1 ? `${names}. ${fill(t.youHave, { count: num(open.mine[0]!.owned) })}` : names;
	});

	const act = deals(() => t.failed);
	const { answer, cancel } = telegramTrpc.telegram.trades;
	let confirming = $state<HTMLDialogElement>();
	const accept = () => {
		confirming?.close();
		if (!open) return;
		const { id, theirs, otherName } = open;
		void act.run(async () => {
			const result = await answer.mutate({ offerId: id, accept: true });
			if (!result.ok) return { said: t.refusals[result.reason] };
			return { said: result.sent ? fill(t.sent, { name: otherName }) : fill(t.traded, { items: namesOf(theirs, t.and) }), to: to({}) };
		});
	};
	const decline = () => open && act.run(async () => {
		const result = await answer.mutate({ offerId: open.id, accept: false });
		return result.ok ? { said: t.declined, to: to({}) } : { said: t.refusals[result.reason] };
	});
	const takeBack = () => open && act.run(async () => ({ said: (await cancel.mutate({ offerId: open.id })) ? t.status.cancelled : t.refusals.gone }));
</script>

<Desk open={shown.asked} back={{ href: to({}), text: t.tabs.propostas }}>
	{#snippet list()}
		<nav class="boxes">
			<a href={base} aria-current={shown.box === 'received' ? 'page' : undefined}>{t.received}</a>
			<a href="{base}?caixa=enviadas" aria-current={shown.box === 'sent' ? 'page' : undefined}>{t.sentBox}</a>
		</nav>
		<Lines rows={shown.rows} open={open?.id} href={(row) => to({ proposta: row.id })}>
			{#snippet line(row)}
				<Pair give={(shown.box === 'received' ? row.to : row.from)[0]} get={(shown.box === 'received' ? row.from : row.to)[0]} />
				<span><b>{row.otherName}</b>{about(row)}</span>
			{/snippet}
		</Lines>
		{#if !shown.rows.length}<p>{shown.box === 'sent' ? t.noSent : t.noReceived}</p>{/if}
		<Pages of={shown} />
	{/snippet}
	{#snippet panel()}
		{#if open}
			<Table theirs={{ title: fill(t.gives, { name: open.otherName }), about: namesOf(open.theirs, t.and), items: open.theirs.map((i) => ({ ...i, owned: i.count })) }} mine={{ title: t.youGive, about: mineAbout, items: open.mine }}>
				{#if !isWaiting(open)}
					<span>{t.status[open.status]}</span>
				{:else if open.box === 'sent'}
					<span>{t.status.waiting}</span><button class="link" onclick={takeBack} disabled={act.busy}>{t.cancelOffer}</button>
				{:else}
					<!-- what the bot suggested was never offered by anyone, so a yes to it only sends an offer -->
					<button class="btn pink" onclick={open.kind === 'match' ? accept : () => confirming?.showModal()} disabled={act.busy || missing.length > 0}>{open.kind === 'match' ? t.wantIt : t.accept}</button>
					<a class="btn" href="{base}?proposta={open.id}&mudar=">{open.kind === 'match' ? t.change : t.counter}</a>
					<button class="link end" onclick={decline} disabled={act.busy}>{t.decline}</button>
				{/if}
			</Table>
		{:else if shown.asked}
			<p class="gone">{t.notFound}</p>
		{/if}
	{/snippet}
</Desk>

<dialog bind:this={confirming} aria-labelledby="confirm">
	<h2 id="confirm">{t.confirmTitle}</h2>
	{#if open}<p>{fill(t.confirmText, { given: namesOf(open.mine, t.and), picked: namesOf(open.theirs, t.and) })}</p>{/if}
	<div class="row">
		<button class="btn pink" onclick={accept}>{t.accept}</button>
		<button class="link" onclick={() => confirming?.close()}>{t.cancel}</button>
	</div>
</dialog>

<style>
	.boxes {
		display: flex;
		gap: 1.4rem;
		margin-bottom: 0.6rem;
	}
	.boxes a {
		padding: 0.5rem 0;
		font-weight: 700;
		text-decoration: none;
	}
	.boxes a[aria-current] {
		box-shadow: 0 4px 0 0 var(--magenta);
	}
	.end {
		margin-left: auto;
	}
	.gone {
		padding: 2rem;
	}
	dialog p {
		margin-top: 0.8rem;
	}
</style>
