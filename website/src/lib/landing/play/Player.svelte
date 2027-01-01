<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { MIN_PIX_COINS } from '@girae/database/constants';
	import { hasLink, type ReportReason } from '@girae/database/reportRules';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, localized, type SiteTexts } from '#lib/i18n.ts';
	import type { PlayerPage } from '#lib/server/player/player.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Blocking from './Blocking.svelte';
	import Item from './market/Item.svelte';
	import { deals, news, rowKey, type Thing } from './market/items.svelte';
	import Message from './Message.svelte';
	import Profile from './Profile.svelte';
	import Reporting from './Reporting.svelte';

	let { player, coins }: { player: PlayerPage; coins: number } = $props();
	const locale = $derived(page.data.locale as Locale);
	const site = $derived(page.data.site as SiteTexts);
	const t = $derived(site.player);
	const name = $derived(player.name);
	const num = (n: number) => n.toLocaleString(HTML_LANG[locale]);
	const to = (path: string) => localized(`/beta/${path}`, locale);
	const { players } = telegramTrpc.telegram;
	const act = deals(() => t.failed);
	beforeNavigate(() => { news.said = ''; });

	const pair = $derived(player.pair);
	const fits = $derived(!!pair && pair.give.length > 0 && pair.get.length > 0);

	const oneSided = $derived.by(() => {
		const { mine = 0, theirs = 0 } = pair?.wanted ?? {};
		const count = mine || theirs;
		return count ? fill(plural(locale, mine ? t.trade.theyWant : t.trade.youWant, count), { name, count: num(count) }) : t.trade.none;
	});

	let paying = $state<HTMLDialogElement>();
	let amount = $state(0);
	let text = $state('');
	const enough = $derived(amount >= MIN_PIX_COINS && amount <= coins);
	const type = (e: Event & { currentTarget: HTMLInputElement }) => {
		amount = Number(e.currentTarget.value.replace(/\D/g, '').slice(0, 10));
		e.currentTarget.value = amount ? num(amount) : '';
	};
	const pay = (e: SubmitEvent) => {
		e.preventDefault();
		if (!enough || hasLink(text) || act.busy) return;
		const sent = amount;
		void act.run(async () => {
			const answer = await players.gift.mutate({ id: player.id, gift: { coins: sent }, text }).finally(() => paying?.close());
			if (!answer) return { said: t.unsure };
			if (answer === 'lacking') return { said: t.coins.lacking };
			if (answer === 'unreachable') return { said: fill(t.unreachable, { name }) };
			amount = 0;
			text = '';
			const done = fill(t.coins.sent, { name, coins: num(sent) });
			return { said: answer === 'quiet' ? `${done} ${t.message.dropped}` : done };
		});
	};

	const talk = () => act.run(async () => {
		const room = await telegramTrpc.telegram.chat.open.mutate({ id: player.id });
		return room ? { said: '', to: to(`bate-papo/${room}`) } : { said: fill(site.chat.cantTalk, { name }) };
	});
	const giveReputation = () => act.run(async () => ({ said: (await players.giveReputation.mutate({ id: player.id })) ? fill(t.reputation.given, { name }) : t.failed }));

	let menu = $state<HTMLDetailsElement>();
	const choose = (what: () => void) => {
		if (menu) menu.open = false;
		what();
	};
	const copy = () => act.run(async () => {
		await navigator.clipboard.writeText(`${page.url.origin}${localized(`/@${player.handle}`, locale)}`);
		return { said: t.menu.copied };
	});
	let blocking = $state<Blocking>();
	const blockedList = $derived(to('perfil/configuracoes/bloqueados'));
	const block = () => {
		// their page doesn't open anymore
		void act.run(async () => (await players.block.mutate({ id: player.id })) ? { said: '', to: blockedList } : { said: t.failed });
	};
	let reporting = $state<Reporting>();
	const report = (asked: { reason: ReportReason; block: boolean }) => act.run(async () => {
		const result = await players.reportPlayer.mutate({ id: player.id, ...asked });
		if (result === 'gone') return { said: t.none };
		return { said: site.notices.reporting[result], to: asked.block ? blockedList : undefined };
	});
</script>

<svelte:window onclick={(e) => { if (menu && !menu.contains(e.target as Node)) menu.open = false; }} />

{#snippet things(items: (Thing & { count: number })[], label: string)}
	<ul aria-label={label} style:--n={items.length}>{#each items as item (rowKey(item))}<li><Item {item} /><b>{item.name}</b></li>{/each}</ul>
{/snippet}

<Profile shown={player.shown} {name} face={player.face} handle={player.handle} mine={false}>
	<div class="under">
		<div class="tools">
			{#if page.data.chats !== null}<button class="btn" disabled={act.busy} onclick={talk}>{site.chat.menu.short}</button>{/if}
			<details bind:this={menu}>
				<summary class="btn" aria-label={t.menu.more}><svg viewBox="0 0 24 6" aria-hidden="true"><circle cx="3" cy="3" r="2.6" /><circle cx="12" cy="3" r="2.6" /><circle cx="21" cy="3" r="2.6" /></svg></summary>
				<div>
					{#if player.handle}<button onclick={() => choose(copy)}>{t.menu.copy}</button>{/if}
					<button onclick={() => choose(() => reporting?.open())}>{t.menu.report}</button>
					<button class="red" onclick={() => choose(() => blocking?.open())}>{t.menu.block}</button>
				</div>
			</details>
		</div>
		<p class="said" role="status">{news.said}</p>
		<div class={['blocks', { two: !pair }]}>
			{#if pair}<section class="match">
				<h2 class="title">{t.trade.title}</h2>
				{#if fits}
					<div class="swap">
						{@render things(pair.give, t.trade.youGive)}
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5h15M15 4.5l4 4-4 4M20 16H5M9 12l-4 4 4 4" /></svg>
						{@render things(pair.get, t.trade.youGet)}
					</div>
					<a class="btn" href={to(`mercado?jogador=${player.id}&par=1`)}>{t.trade.propose}</a>
				{:else}
					<p>{oneSided}</p>
					<a class="btn" href={to(`mercado?jogador=${player.id}`)}>{t.trade.start}</a>
				{/if}
			</section>{/if}
			<section class="gift">
				<h2 class="title">{t.gift.title}</h2>
				<div class="both">
					<a class="btn" href={to(`jogador/${player.id}/cards`)}>{t.gift.cards}</a>
					<button class="btn" onclick={() => paying?.showModal()}>{t.gift.coins}</button>
				</div>
			</section>
			<section class="reputation">
				<h2 class="title">{t.reputation.title}</h2>
				<p>{player.gaveReputation ? t.reputation.used : t.reputation.about}</p>
				{#if !player.gaveReputation}<button class="btn" disabled={act.busy} onclick={giveReputation}>{fill(t.reputation.give, { name })}</button>{/if}
			</section>
		</div>
	</div>
</Profile>

<dialog class="paying" bind:this={paying} aria-labelledby="paying">
	<form onsubmit={pay}>
		<h2 class="title" id="paying">{fill(t.coins.title, { name })}</h2>
		<input inputmode="numeric" autocomplete="off" required aria-label={t.coins.amount} aria-describedby="purse" placeholder={num(MIN_PIX_COINS)} value={amount ? num(amount) : ''} oninput={type} />
		<p id="purse">{fill(t.coins.have, { coins: num(coins) })}{#if amount > 0 && amount < MIN_PIX_COINS}{' '}{fill(t.coins.min, { min: num(MIN_PIX_COINS) })}{/if}</p>
		<Message bind:text {name} writing={player.writing} />
		<div class="row">
			<button class="btn" disabled={!enough || hasLink(text) || act.busy}>{t.coins.send}</button>
			<button class="link" type="button" onclick={() => paying?.close()}>{t.cancel}</button>
		</div>
	</form>
</dialog>

<Blocking bind:this={blocking} {name} onblock={block} />

<Reporting bind:this={reporting} {name} onreport={report} />

<style>
	.under {
		position: relative;
		z-index: 2;
	}
	.tools {
		position: absolute;
		right: var(--gut);
		bottom: calc(100% + 1.1rem);
		display: flex;
		gap: 0.7rem;
	}
	.tools > .btn {
		min-height: 2.9rem;
		padding: 0 1.1rem;
	}
	details {
		position: relative;
	}
	summary {
		padding: 0 1rem;
		min-height: 2.9rem;
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary svg {
		width: 1.7rem;
		fill: currentColor;
	}
	details div {
		position: absolute;
		right: 0;
		top: calc(100% + 0.5rem);
		z-index: 3;
		display: grid;
		min-width: 12rem;
		overflow: hidden;
		border: 4px solid var(--fg);
		border-radius: 0.7rem;
		background: var(--bg);
	}
	details div button {
		min-height: 2.9rem;
		padding: 0 1rem;
		font-weight: 800;
		font-size: 1.1rem;
		text-align: left;
	}
	details div button:hover {
		text-decoration: underline;
	}
	.said {
		max-width: none;
		padding: 0.8rem var(--gut);
		border-top: 4px solid var(--ink);
		background: var(--bg);
		font-weight: 800;
		font-size: 1.15rem;
	}
	.said:empty {
		display: none;
	}
	.blocks {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
		border-top: 4px solid var(--ink);
		color: var(--ink);
	}
	.two {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	section {
		display: flex;
		flex-direction: column;
		align-items: start;
		gap: 0.8rem;
		padding: 1.5rem 1.8rem 2rem;
	}
	section + section {
		border-left: 4px solid var(--ink);
	}
	section:first-child {
		padding-left: var(--gut);
	}
	section .title {
		font-size: 2.1rem;
	}
	section p {
		font-weight: 600;
		font-size: 1.15rem;
	}
	section > :last-child {
		margin-top: auto;
	}
	.match {
		background: #33e6da;
	}
	.gift {
		background: #ffc530;
	}
	.reputation {
		background: #ff94dc;
		overflow-wrap: anywhere;
	}
	.reputation .btn {
		display: block;
		max-width: 100%;
		overflow: hidden;
		line-height: 2.9rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.both {
		display: flex;
		flex-wrap: wrap;
		gap: 0.7rem;
	}
	.both .btn {
		padding: 0 1.1rem;
	}
	.swap {
		display: flex;
		align-items: center;
		gap: 1rem;
		width: 100%;
	}
	.swap ul {
		display: grid;
		flex: 0 1 calc(var(--n) * 9.2rem);
		grid-template-columns: repeat(var(--n), minmax(0, 8.5rem));
		gap: 0.7rem;
		min-width: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.swap b {
		display: block;
		margin-top: 0.4rem;
		font-weight: 800;
		line-height: 1.15;
		overflow-wrap: anywhere;
	}
	.swap svg {
		flex: none;
		width: 3rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	dialog {
		width: min(31rem, calc(100vw - 2.5rem));
		font-weight: 600;
		font-size: 1.15rem;
	}
	dialog .title {
		font-size: 2.1rem;
		overflow-wrap: anywhere;
	}
	dialog p {
		margin-top: 0.8rem;
	}
	.paying {
		border-color: var(--ink);
		background: #ffc530;
		color: var(--ink);
	}
	.paying input {
		margin-top: 0.9rem;
		padding: 0.7rem 1rem;
		border-color: var(--ink);
		border-width: 4px;
		background: #fff;
		color: var(--ink);
		font: italic 900 3rem/1 'Girae Title', 'Girae Text', Arial, sans-serif;
	}
	.paying input::placeholder {
		color: #857e89;
	}
	.paying p {
		margin-block: 0.7rem;
	}
	.paying .btn:disabled {
		opacity: 0.55;
	}
	@media (max-width: 820px) {
		/* a row of its own, or it covers the numbers */
		.tools {
			position: static;
			padding: 0.9rem var(--gut);
			border-bottom: 4px solid var(--ink);
			background: var(--paper);
		}
		.tools > .btn {
			flex: 1;
			justify-content: center;
		}
		summary {
			min-height: 2.75rem;
			padding: 0 0.6rem;
		}
		summary svg {
			width: 1.4rem;
		}
		.blocks {
			grid-template-columns: minmax(0, 1fr);
		}
		section {
			padding: 1.2rem var(--gut) 1.4rem;
		}
		section + section {
			border-top: 4px solid var(--ink);
			border-left: 0;
		}
		section .title {
			font-size: 1.6rem;
		}
		.swap b {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.paying input {
			font-size: 2.4rem;
		}
	}
</style>
