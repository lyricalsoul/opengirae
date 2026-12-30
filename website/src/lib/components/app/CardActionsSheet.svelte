<script lang="ts">
	import { assetUrl } from '#lib/app/assets.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';
	import ItemActions, { type ItemAction } from './ItemActions.svelte';
	import { clipUrl, isLocked, kindOf, setTradable, wordsFor, type ShelfItem } from '#lib/app/shelf.svelte.ts';
	import { findTrade, market } from '#lib/app/market.svelte.ts';
	import { fill, t } from '#lib/app/texts.ts';
	import { wide } from '#lib/app/wide.svelte.ts';

	let {
		card,
		readOnly = false,
		onClose,
		onDiscarded,
	}: {
		card: ShelfItem | undefined;
		readOnly?: boolean;
		onClose: () => void;
		onDiscarded: (id: number, remainingCount: number) => void;
	} = $props();

	let confirmOpen = $state(false);
	let discarding = $state(false);
	let isFavorite = $state(false);
	let onWishlist = $state(false);
	// starts as the row says, then follows the server
	let tradable = $state(false);
	let clip = $state.raw<HTMLAudioElement | undefined>(undefined);
	let playing = $state(false);

	let owned = $derived(!!card && card.ownedCount > 0);
	let kind = $derived(kindOf(card ?? {}));
	let words = $derived(wordsFor(kind));

	$effect(() => {
		const shown = card;
		if (!shown) return;
		const { status } = telegramTrpc.telegram[kindOf(shown)];
		onWishlist = false;
		isFavorite = false;
		tradable = shown.tradable;
		// a slow answer about the previous card must not relabel this one's buttons
		if (!readOnly) status.query({ id: shown.id }).then((now) => {
			if (card !== shown) return;
			({ onWishlist, isFavorite } = now);
			if (shown.ownedCount > 0) tradable = now.tradable;
		}).catch(() => {});

		if (shown.type !== 'single' || !shown.appleMusicId) return;
		// asked for now and not on the tap, because phones only play a sound right after one
		clipUrl(shown.appleMusicId).then((url) => {
			if (card !== shown || !url) return;
			clip = new Audio(assetUrl(url));
			clip.onended = () => (playing = false);
		}).catch(() => {});
		return () => {
			clip?.pause();
			clip = undefined;
			playing = false;
		};
	});

	async function togglePlay() {
		if (!clip) return;
		playing = !playing;
		if (!playing) return clip.pause();
		const started = clip;
		try {
			await started.play();
		} catch {
			// closing the sheet also ends up here
			if (clip !== started || !playing) return;
			playing = false;
			toast.error(t.discoteca.playFailed);
		}
	}

	// the sheet closes after each choice, the panel stays and shows what changed
	function done() {
		if (!wide.current) onClose();
	}
	function save(work: Promise<unknown>, undo: () => void) {
		const shown = card;
		work.catch(() => {
			toast.error(t.common.saveFailed);
			if (card === shown) undo();
		});
		done();
	}

	async function copyId() {
		if (!card) return;
		const id = String(card.id);
		done();
		try {
			await navigator.clipboard.writeText(id);
			if (wide.current) toast.success(fill(t.cards.copied, { id }));
		} catch {
			toast.error(fill(t.cards.copyFailed, { id }));
		}
	}

	function setFavorite() {
		if (!card || isFavorite) return;
		const { id, type } = card;
		const { cards, inventory } = telegramTrpc.telegram;
		isFavorite = true;
		save(type ? inventory.saveProfile.mutate(type === 'album' ? { favoriteAlbumId: id } : { favoriteSongId: id }) : cards.setFavorite.mutate({ id }), () => (isFavorite = false));
	}

	function toggleWishlist() {
		if (!card) return;
		const { wishlistAdd, wishlistRemove } = telegramTrpc.telegram[kind];
		const before = onWishlist;
		onWishlist = !before;
		save((before ? wishlistRemove : wishlistAdd).mutate({ id: card.id }), () => (onWishlist = before));
	}

	function toggleTradable() {
		if (!card) return;
		const item = card;
		const before = tradable;
		tradable = !before;
		const work = telegramTrpc.telegram[kind].setTradable.mutate({ id: item.id, tradable: !before });
		// the row behind it says so too
		work.then(() => setTradable(item, !before), () => {});
		save(work, () => (tradable = before));
	}

	async function discard(selections: { id: number; quantity: number }[]) {
		const selection = selections[0];
		if (!selection) return;
		discarding = true;
		try {
			const result = await telegramTrpc.telegram[kind].discard.mutate(selection);
			if (result) onDiscarded(selection.id, result.remainingCount);
			else toast.error(words.notThatMany);
		} catch {
			toast.error(words.discardFailed);
		} finally {
			discarding = false;
			confirmOpen = false;
			onClose();
		}
	}

	const actions = $derived.by(() => {
		const list: ItemAction[] = [];
		if (clip) list.push({ label: playing ? t.discoteca.stop : t.discoteca.play, onClick: togglePlay });
		list.push({ label: words.copyId, onClick: copyId });
		if (readOnly) return list;
		list.push({ label: onWishlist ? t.cards.removeWish : t.cards.addWish, onClick: toggleWishlist });
		if (market.enabled && card && !owned) list.push({ label: t.market.find, onClick: () => { const item = card!; onClose(); findTrade(item); } });
		if (owned) list.push(
			{ label: isFavorite ? words.isFavorite : words.favorite, onClick: setFavorite },
			{ label: tradable ? t.cards.markNotTradable : t.cards.markTradable, onClick: toggleTradable },
			{ label: words.deleteCard, onClick: () => (confirmOpen = true), red: true },
		);
		return list;
	});
</script>

<ItemActions
	item={card}
	{actions}
	locked={!!card && (readOnly ? isLocked(card) : owned && !tradable)}
	faded={readOnly && !!card && isLocked(card)}
	credit={clip ? t.discoteca.clipCredit : ''}
	{onClose}
/>

<DiscardConfirmDialog
	opened={confirmOpen}
	cards={card ? [card] : []}
	confirming={discarding}
	onConfirm={discard}
	onCancel={() => (confirmOpen = false)}
/>
