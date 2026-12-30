<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { AscensionState, StepOf } from '#lib/server/player/prestige.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { changes } from './act.svelte';
	import { news } from './live.svelte';

	let { shown, prestige }: { shown: Exclude<AscensionState, { state: 'no' }>; prestige: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).prestige);
	const lang = $derived(HTML_LANG[locale]);
	const num = (n: number) => n.toLocaleString(lang);
	const shop = $derived(localized('/beta/loja/prestigio', locale));
	const counted = (kind: keyof typeof t.losses, count: number) => fill(plural(locale, t.losses[kind], count), { count: num(count) });

	let here = $state(false);
	const day = (at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' });
	// only in the browser: the server doesn't know the player's time zone
	const moment = (at: number) => (here ? new Date(at).toLocaleString(lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '…');

	const act = changes(() => t.failed);
	// someone may have answered since
	const look = () => { if (shown.state === 'waiting' && !document.hidden && !act.busy) void refreshAll(); };
	onMount(() => {
		here = true;
		document.addEventListener('visibilitychange', look);
		return () => document.removeEventListener('visibilitychange', look);
	});
	let newest = news.now?.newest;
	$effect(() => {
		const now = news.now?.newest;
		if (now === newest) return;
		newest = now;
		look();
	});

	let dialog = $state<HTMLDialogElement>();
	let typed = $state('');
	let promised = $state(0);
	const matches = $derived(typed.trim().toLocaleLowerCase(lang) === t.confirm.word);
	const ask = (step: StepOf<'can'>) => {
		typed = '';
		promised = step.prestige;
		dialog?.showModal();
	};
	const going = (step: StepOf<'can'>) => step.accounts.filter((a) => a.is !== 'empty').length;
	const what = (step: StepOf<'can'>) =>
		new Intl.ListFormat(lang).format(step.losses.map((l) => counted(l.kind, l.count)));
	const ascend = (e: SubmitEvent) => {
		e.preventDefault();
		if (!matches) return;
		dialog?.close();
		void act.run(async () => {
			const answer = await telegramTrpc.telegram.prestige.ascend.mutate({ promised });
			scrollTo(0, 0);
			return answer === 'no' ? t.changed : undefined;
		});
	};
	const cancel = (id: number) => act.run(async () => ((await telegramTrpc.telegram.prestige.cancelAscension.mutate({ id })) ? t.waiting.cancelled : undefined));
</script>

{#if shown.state === 'done'}
	<section class="block yellow">
		<h1 class="title">{t.ascended.title}</h1>
		<strong>+{num(shown.received)}</strong>
		<p>{fill(t.ascended.has, { prestige: num(prestige) })}</p>
	</section>
	<div class="body">
		<p>{fill(plural(locale, t.ascended.zero, shown.accounts), { count: shown.accounts })} {fill(t.again, { date: day(shown.again) })}</p>
		<div class="row">
			<a class="btn pink" href={shop}>{t.ascended.upgrades}</a>
			<a class="link" href={localized('/beta/girar', locale)}>{t.ascended.draw}</a>
		</div>
	</div>
{:else if shown.state === 'waiting'}
	{const left = $derived(shown.members.filter((m) => m.is === 'waiting').length)}
	<section class="block">
		<h1 class="title">{fill(plural(locale, t.waitingFor, left), { count: left })}</h1>
		<p>{fill(t.waiting.until, { date: moment(shown.until) })}</p>
	</section>
	<div class="body">
		<ul>
			{#each shown.members as member (member.id)}
				<li><span>{member.name}</span><b>{member.is === 'you' ? t.review.you : member.is === 'empty' ? t.review.empty : t.waiting[member.is]}</b></li>
			{/each}
		</ul>
		<p>{t.waiting.how}</p>
		<p>{fill(t.waiting.worth, { prestige: num(shown.promised) })}</p>
		<p class="said" role="status">{act.said}</p>
		<div class="row"><button class="btn red" disabled={act.busy} onclick={() => cancel(shown.id)}>{t.waiting.cancel}</button><a class="link" href={shop}>{t.review.back}</a></div>
	</div>
{:else}
	<div class="review">
		<section class="block">
			<h1 class="title">{t.ascend}</h1>
			<strong>+{num(shown.prestige)}</strong>
			<p>{fill(t.review.about, { prestige: num(shown.prestige) })}</p>
		</section>
		<div class="body">
			{#if act.said || shown.ended}<p class="said" role="status">{act.said || fill(t.ended[shown.ended!.status] as '{name}', { name: shown.ended!.name })}</p>{/if}
			<div>
				<h2 class="title">{t.review.lose}</h2>
				<ul>{#each shown.losses as loss (loss.kind)}<li><span>{counted(loss.kind, loss.count)}</span><b>{fill(t.review.points, { points: num(loss.points) })}</b></li>{/each}</ul>
			</div>
			{#if shown.accounts.length > 1}
				<div>
					<h2 class="title">{t.review.accounts}</h2>
					<ul>
						{#each shown.accounts as account (account.id)}
							<li><span>{account.name}{#if account.is !== 'empty'}<small>{account.cards ? counted('cards', account.cards) : fill(t.review.points, { points: num(account.points) })}</small>{/if}</span><b>{t.review[account.is]}</b></li>
						{/each}
					</ul>
					<p>{t.review.why}</p>
				</div>
			{/if}
			<div class="wide">
				<h2 class="title">{t.review.keep}</h2>
				<p>{t.review.kept}</p>
			</div>
			<div class="row wide">
				<button class="btn pink" disabled={act.busy} onclick={() => ask(shown)}>{t.review.proceed}</button>
				<a class="link" href={shop}>{t.review.back}</a>
			</div>
		</div>
	</div>
	<dialog bind:this={dialog} aria-labelledby="sure">
		<form onsubmit={ascend}>
			<h2 id="sure">{fill(t.confirm.title, { prestige: num(promised) })}</h2>
			<p>{fill(plural(locale, t.confirm.willLose, going(shown)), { count: going(shown), what: what(shown) })}</p>
			<label>{fill(t.confirm.type, { word: t.confirm.word })}<input bind:value={typed} maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
			<div class="row">
				<button class="btn red" disabled={!matches}>{t.ascend}</button>
				<button class="link" type="button" onclick={() => dialog?.close()}>{t.cancel}</button>
			</div>
		</form>
	</dialog>
{/if}

<style>
	.block {
		padding: 1.2rem var(--gut) 1.4rem;
		background: var(--ink);
		color: #fff;
		--sticker: none;
	}
	.block .title {
		color: inherit;
		font-size: 2.3rem;
		line-height: 1.15;
	}
	.block strong {
		display: block;
		margin: 0.7rem 0 0.8rem;
		color: var(--yellow);
		font: italic 900 7rem / 0.9 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.block .title + p {
		margin-top: 0.8rem;
	}
	.yellow {
		background: var(--yellow);
		color: var(--ink);
	}
	.yellow strong {
		padding-left: 0.4rem;
		color: var(--magenta);
		font-size: 9.5rem;
		-webkit-text-stroke: 12px var(--ink);
		paint-order: stroke fill;
	}
	p {
		font-weight: 600;
		line-height: 1.4;
	}
	.body {
		display: grid;
		gap: 1.6rem;
		max-width: 44rem;
		padding: 1.4rem var(--gut) 2.5rem;
	}
	.body .title {
		margin-bottom: 0.5rem;
		font-size: 1.6rem;
		line-height: 1.15;
	}
	.body .row {
		margin-top: 0;
	}
	.row a.link {
		display: inline-flex;
		align-items: center;
	}
	.said {
		font-weight: 800;
	}
	.said:empty {
		display: none;
	}
	ul {
		padding: 0;
		border-bottom: 3px solid var(--fg);
		list-style: none;
	}
	ul + p {
		margin-top: 0.6rem;
	}
	.body > ul + p {
		margin-top: 0;
	}
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.6rem 0;
		border-top: 3px solid var(--fg);
		font-weight: 600;
	}
	li span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	li b {
		text-align: right;
	}
	small {
		display: block;
		font-weight: 500;
		font-size: 0.9rem;
	}
	dialog h2 {
		font-size: 1.6rem;
		line-height: 1.15;
	}
	dialog p {
		margin-top: 0.8rem;
	}
	dialog .btn:disabled {
		opacity: 0.45;
	}
	@media (min-width: 821px) {
		.review {
			display: grid;
			/* the side margin grows with the window */
			grid-template-columns: calc(var(--gut) + 18.5rem) minmax(0, 1fr);
			min-height: var(--room);
		}
		.review .block {
			padding: 2rem 1.5rem 1.4rem var(--gut);
		}
		.review .body {
			grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
			align-content: start;
			gap: 2rem 2.6rem;
			max-width: none;
			padding: 2rem var(--gut) 2.5rem 2.4rem;
		}
		.wide,
		.review .said {
			grid-column: 1 / -1;
		}
	}
</style>
