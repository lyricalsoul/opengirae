<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fill, type Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import type { NoticeRow, NoticesPage } from '#lib/server/player/notices.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import Blocking from './Blocking.svelte';
	import Face from './Face.svelte';
	import { news } from './live.svelte';
	import Picture from './Picture.svelte';
	import Reporting from './Reporting.svelte';

	let { notices }: { notices: NoticesPage } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).notices);
	const here = $derived(localized('/beta/notificacoes', locale));
	const act = changes(() => t.failed);
	const newest = $derived(notices.rows[0]?.id ?? 0);

	// the ones that were new when they showed up here stay marked until the page is left
	const fresh = new Set<number>();
	const isNew = (row: NoticeRow) => {
		if (row.isNew) fresh.add(row.id);
		return fresh.has(row.id);
	};

	// seen, but only while someone is looking
	async function seen() {
		if (document.hidden || !notices.isFirst || !notices.rows.some((r) => r.isNew)) return;
		await telegramTrpc.telegram.notices.markRead.mutate({ id: newest }).catch(() => {});
		news.now = { ...news.now, unread: 0, newest: Math.max(newest, news.now?.newest ?? 0) };
	}
	onMount(() => {
		document.addEventListener('visibilitychange', seen);
		return () => document.removeEventListener('visibilitychange', seen);
	});
	$effect(() => {
		void newest;
		void seen();
	});
	$effect(() => {
		if (notices.isFirst && (news.now?.newest ?? 0) > newest && !act.busy) void refreshAll();
	});

	const answer = (id: number, accept: boolean) => act.run(async () => {
		const result = await telegramTrpc.telegram.notices.answer.mutate({ id, accept });
		return result ? t.answers[result] : t.failed;
	});
	let asking = $state<HTMLDialogElement>();
	let asked = $state<NoticeRow>();
	const accept = (row: NoticeRow) => {
		if (!row.ask?.confirm) return void answer(row.id, true);
		asked = row;
		asking?.showModal();
	};

	let clearing = $state<HTMLDialogElement>();
	const clear = () => {
		clearing?.close();
		const id = newest;
		void act.run(async () => {
			await telegramTrpc.telegram.notices.clear.mutate({ id });
			// the newest one known is gone, and waiting for it would load the page forever
			news.now = { ...news.now, unread: 0, newest: 0 };
			return t.clearing.done;
		});
	};

	let reporting = $state<Reporting>();
	let reported = $state<NoticeRow['message']>();
	const startReport = async (message: NoticeRow['message']) => {
		reported = message;
		await tick();
		reporting?.open();
	};
	let blocking = $state<Blocking>();
	let toBlock = $state<NoticeRow>();
	const startBlock = async (row: NoticeRow) => {
		toBlock = row;
		await tick();
		blocking?.open();
	};
	const block = () => act.run(async () => ((await telegramTrpc.telegram.players.block.mutate({ id: toBlock!.block! })) ? fill(t.actions.blocked, { name: toBlock!.from!.name }) : t.failed));
	const thank = (row: NoticeRow) => act.run(async () => (await telegramTrpc.telegram.notices.thank.mutate({ id: row.id })) ? undefined : t.failed);

	let choosing = $state<HTMLDialogElement>();
	const alerting = changes(() => t.failed);
	const set = (alerts: { drawsFull?: boolean; wishInStore?: boolean }) => alerting.run(async () => void (await telegramTrpc.telegram.notices.setAlerts.mutate(alerts)));
</script>

<section>
	<div class="head">
		<h1 class="title">{t.title}</h1>
		<div class="tools">
			{#if notices.isFirst && notices.rows.some((r) => !r.ask)}<button class="link" disabled={act.busy} onclick={() => clearing?.showModal()}>{t.clearing.start}</button>{/if}
			<button class="link" onclick={() => choosing?.showModal()}>{t.switches.link}</button>
		</div>
	</div>
	<p class="said" role="status">{act.said}</p>
	{#if notices.rows.length}
		<ol>
			{#each notices.rows as row (row.id)}
				{const marked = $derived(isNew(row))}
				<li class={{ marked }}>
					{#if row.picture}
						<span class="side"><Picture id={row.picture.id} name={row.picture.name} src={row.picture.imageUrl} square={row.picture.square} small /></span>
					{:else if row.from}
						<span class="side"><Face name={row.from.name} face={row.from.face} /></span>
					{:else}
						<span></span>
					{/if}
					<div>
						<h2>{#if row.href}<a href={row.href}>{row.title}</a>{:else}{row.title}{/if}{#if marked}<i><span class="sr">{t.isNew}</span></i>{/if}</h2>
						{#each row.body as line (line)}<p>{line}</p>{/each}
						{#if row.message}<blockquote>{row.message.text}</blockquote>{/if}
						<time datetime={row.at}>{row.ago}</time>
						{#if row.ask}
							<div class="answer">
								<button class="btn pink" disabled={act.busy} onclick={() => accept(row)}>{t.actions.accept}</button>
								<button class="btn" disabled={act.busy} onclick={() => answer(row.id, false)}>{t.actions.refuse}</button>
							</div>
						{:else if row.gift}
							<div class="answer">
								{#if row.gift.thanked}<p>{t.actions.thanked}</p>{:else}<button class="btn pink" disabled={act.busy} onclick={() => thank(row)}>{t.actions.thank}</button>{/if}
								{#if row.from?.href}<a class="btn" href={row.from.href}>{t.actions.giveBack}</a>{/if}
								{#if row.message && !row.message.reported}<button class="link" disabled={act.busy} onclick={() => startReport(row.message)}>{t.reporting.start}</button>{/if}
							</div>
							{#if row.message?.reported}<p>{t.reporting.done}</p>{/if}
						{:else if row.block}
							<div class="answer"><button class="link" disabled={act.busy} onclick={() => startBlock(row)}>{fill(t.actions.block, { name: row.from!.name })}</button></div>
						{:else if row.link}
							<div class="answer"><a class={{ btn: true, pink: row.link.strong }} href={row.link.href}>{row.link.text}</a></div>
						{/if}
					</div>
				</li>
			{/each}
		</ol>
	{:else}
		<p>{t.none}</p>
	{/if}
	<div class="more">
		{#if !notices.isFirst}<a href={here}>{t.newest}</a>{/if}
		{#if notices.older}<a href="{here}?antes={notices.older}">{t.older}</a>{/if}
	</div>
</section>

<dialog bind:this={asking} aria-labelledby="asking">
	<h2 id="asking">{asked?.title}</h2>
	<p>{asked?.ask?.confirm}</p>
	<div class="row">
		<button class="btn pink" onclick={() => { asking?.close(); if (asked) void answer(asked.id, true); }}>{t.actions.accept}</button>
		<button class="link" onclick={() => asking?.close()}>{t.actions.cancel}</button>
	</div>
</dialog>

<dialog bind:this={clearing} aria-labelledby="clearing">
	<h2 id="clearing">{t.clearing.title}</h2>
	<p>{t.clearing.note}</p>
	<div class="row">
		<button class="btn red" onclick={clear}>{t.clearing.go}</button>
		<button class="link" onclick={() => clearing?.close()}>{t.actions.cancel}</button>
	</div>
</dialog>

<Reporting bind:this={reporting} name={reported?.by ?? ''} text={reported?.text}
	onreport={(asked) => act.run(async () => (reported ? t.reporting[await telegramTrpc.telegram.players.report.mutate({ id: reported.id, ...asked })] : undefined))} />

<Blocking bind:this={blocking} name={toBlock?.from?.name ?? ''} onblock={block} />

<dialog bind:this={choosing} aria-labelledby="choosing">
	<h2 id="choosing">{t.switches.title}</h2>
	<label class="check"><input type="checkbox" checked={notices.alerts.drawsFull} disabled={alerting.busy} onchange={(e) => set({ drawsFull: e.currentTarget.checked })} />{t.switches.drawsFull}</label>
	<label class="check"><input type="checkbox" checked={notices.alerts.wishInStore} disabled={alerting.busy} onchange={(e) => set({ wishInStore: e.currentTarget.checked })} />{t.switches.wishInStore}</label>
	<p>{t.switches.help}</p>
	<p role="alert">{alerting.said}</p>
	<button class="link" onclick={() => choosing?.close()}>{t.switches.close}</button>
</dialog>

<style>
	section {
		max-width: calc(44rem + 2 * var(--gut));
		margin: 0 auto;
		padding: clamp(1.5rem, 4vw, 2.75rem) max(1.25rem, var(--gut)) 4rem;
		font-size: 1.0625rem;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1.5rem;
	}
	.tools {
		display: flex;
		gap: 1.5rem;
	}
	.said:empty {
		display: none;
	}
	.said {
		margin-top: 0.75rem;
		font-weight: 700;
	}
	ol {
		margin-top: 1rem;
		padding: 0;
		border-bottom: 3px solid var(--fg);
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 3.6rem minmax(0, 1fr);
		gap: 1.1rem;
		padding: 1.15rem 0;
		border-top: 3px solid var(--fg);
	}
	li h2 {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		font-weight: 600;
		font-size: 1.125rem;
		line-height: 1.3;
		letter-spacing: 0;
		overflow-wrap: anywhere;
	}
	.marked h2 {
		font-weight: 800;
	}
	li a:not(.btn) {
		text-decoration: none;
	}
	li a:not(.btn):hover {
		text-decoration: underline;
	}
	i {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		border-radius: 50%;
		background: var(--magenta);
	}
	li p {
		margin-top: 0.2rem;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}
	time {
		display: block;
		margin-top: 0.2rem;
		font-size: 0.9375rem;
	}
	time::first-letter {
		text-transform: uppercase;
	}
	.side {
		--face: 3.6rem;
	}
	.answer {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.6rem 0.9rem;
		margin-top: 0.75rem;
	}
	.answer .btn {
		min-height: 2.75rem;
		padding: 0 1.1rem;
		font-size: 1.0625rem;
	}
	.more {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}
	.more a {
		display: inline-flex;
		align-items: center;
		min-height: 2.75rem;
		margin-top: 0.5rem;
		font-weight: 700;
	}
	dialog p {
		margin-top: 1rem;
	}
	dialog p:empty {
		display: none;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		min-height: 2.75rem;
	}
	blockquote {
		width: fit-content;
		margin: 0.6rem 0 0;
		padding: 0.7rem 1rem;
		border-radius: 0.2rem 0.9rem 0.9rem 0.9rem;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 700;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.check input {
		flex: none;
		width: 1.4rem;
		min-height: 1.4rem;
		height: 1.4rem;
		margin: 0;
		accent-color: var(--magenta);
	}
</style>
