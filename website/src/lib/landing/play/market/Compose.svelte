<script lang="ts">
	import { page } from '$app/state';
	import { MAX_ITEMS_PER_TRADE_SIDE } from '@girae/database/constants';
	import { sameItems } from '@girae/database/tradeRules';
	import { fill, type Locale } from '@girae/i18n';
	import { localized, type SiteTexts } from '#lib/i18n.ts';
	import type { View } from '#lib/server/player/market.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { deals, namesOf, news, toItem, type Chosen } from './items.svelte';
	import { closePicker, itemsFrom, openPicker, recounted, toggled } from './pick';
	import PickItems, { type Pickable } from './PickItems.svelte';
	import Table from './Table.svelte';
	import Workbench from './Workbench.svelte';

	let { shown }: { shown: View<'compose'> & { trade: object } } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).market);
	// it stays what it was while a trade is put together
	// svelte-ignore state_referenced_locally
	const { trade: { partner, listing, offer }, given: first, picked: asked } = shown;

	type Side = 'give' | 'get';
	const chosen = $state<Record<Side, Chosen[]>>({ give: first, get: asked });
	let side = $state<Side>(asked.length && !first.length ? 'give' : 'get');
	const ready = $derived(chosen.give.length > 0 && chosen.get.length > 0);
	// the same as what they offered isn't an answer. what the bot suggested nobody has offered yet
	const isTheirs = $derived(!!offer && offer.kind !== 'match' && sameItems(offer.mine, chosen.give) && sameItems(offer.theirs, chosen.get));

	const pick = (next: Side) => {
		side = next;
		openPicker();
	};
	const toggle = (item: Pickable) => {
		const next = toggled(chosen[side], item);
		news.said = next ? '' : fill(t.maxPerSide, { max: MAX_ITEMS_PER_TRADE_SIDE });
		if (next) chosen[side] = next;
	};
	const sources = $derived(side === 'get'
		? [
			{ text: t.fromWishlist, empty: fill(t.noneWished, { name: partner.name }), load: itemsFrom({ list: 'theirs', partnerId: partner.id, onlyWished: true }) },
			{ text: t.everything, empty: t.nobodyTrading, load: itemsFrom({ list: 'theirs', partnerId: partner.id }) },
		]
		: [
			{ text: fill(t.theyWant, { name: partner.name }), empty: fill(t.nothingTheyWant, { name: partner.name }), load: itemsFrom({ list: 'mine', partnerId: partner.id, onlyWished: true }) },
			{ text: t.yourList, empty: t.emptyTroco, load: itemsFrom({ list: 'mine', partnerId: partner.id }) },
			{ text: t.allYours, empty: t.haveNone, load: itemsFrom({ list: 'owned', partnerId: partner.id }) },
		]);

	const act = deals(() => t.failed);
	const send = () => act.run(async () => {
		const result = await telegramTrpc.telegram.trades.send.mutate({
			toUserId: partner.id, listingId: offer ? undefined : listing?.id, previousOfferId: offer?.id, given: chosen.give.map(toItem), picked: chosen.get.map(toItem),
		});
		if (!result.ok) return { said: t.refusals[result.reason] };
		return { said: fill(t.sent, { name: partner.name }), to: localized(`/beta/mercado/propostas?caixa=enviadas&proposta=${result.offerId}`, locale) };
	});
</script>

{#snippet button(which: Side)}<button class="link" onclick={() => pick(which)}>{chosen[which].length ? t.change : t.choose}</button>{/snippet}
{#snippet changeGet()}{@render button('get')}{/snippet}
{#snippet changeGive()}{@render button('give')}{/snippet}

<Workbench>
	{#snippet picker()}
		{#key side}
			<PickItems title={side === 'get' ? t.pickGet : t.pickGive} search={t.search} {sources} chosen={chosen[side]} ontoggle={toggle}
				oncount={{ max: (i) => i.owned, set: (i, n) => (chosen[side] = recounted(chosen[side], i, n)) }} done={{ text: t.done, run: closePicker }}>
				{#if side === 'give' && listing?.options.length}
					<!-- sets their listing asks for -->
					<ul>
						{#each listing.options as option, i (i)}
							{const lacks = $derived(option.filter((o) => o.owned < o.count))}
							<li><button class="link" aria-pressed={sameItems(option, chosen.give)} disabled={lacks.length > 0} onclick={() => (chosen.give = option)}>{namesOf(option, t.and)}</button>{#if lacks.length}<small>{fill(t.youLack, { name: namesOf(lacks, t.and) })}</small>{/if}</li>
						{/each}
					</ul>
				{/if}
			</PickItems>
		{/key}
	{/snippet}
	<Table split
		theirs={{ title: fill(t.gives, { name: partner.name }), about: chosen.get.length ? namesOf(chosen.get, t.and) : t.pickGet, items: chosen.get, more: changeGet }}
		mine={{ title: t.youGive, about: chosen.give.length ? namesOf(chosen.give, t.and) : t.pickGive, items: chosen.give, more: changeGive }}>
		<button class="btn pink" onclick={send} disabled={!ready || isTheirs || act.busy}>{offer && offer.kind !== 'match' ? t.sendCounter : t.sendOffer}</button>
		<span>{fill(t.needsYes, { name: partner.name })}</span>
	</Table>
</Workbench>

<style>
	ul {
		margin-bottom: 0.8rem;
		padding: 0;
		list-style: none;
	}
	li button {
		text-align: left;
	}
	li button[aria-pressed='true'] {
		text-decoration-color: var(--magenta);
		text-decoration-thickness: 4px;
	}
	small {
		display: block;
		font-size: 0.9375rem;
	}
	.link:disabled {
		opacity: 0.6;
	}
</style>
