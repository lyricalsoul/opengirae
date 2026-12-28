<script lang="ts">
	import { assetUrl } from '$lib/app/assets';
	import { Actions, ActionsGroup, ActionsButton, ActionsLabel } from 'konsta/svelte';
	import { telegramTrpc } from '$lib/trpc/telegramClient';
	import { toast } from '$lib/stores/toast.svelte';
	import DiscardConfirmDialog from './DiscardConfirmDialog.svelte';
	import { clipUrl, emojiOf, isLocked, kindOf, shapeOf, wordsFor, type ShelfItem } from '$lib/app/shelf.svelte';
	import { findTrade, market } from '$lib/app/market.svelte';
	import { fill, t } from '$lib/app/texts';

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

	const saveFailed = () => toast.error(t.common.saveFailed);

	async function copyId() {
		if (!card) return;
		const id = String(card.id);
		onClose();
		await navigator.clipboard.writeText(id).catch(() => toast.error(fill(t.cards.copyFailed, { id })));
	}

	function setFavorite() {
		if (!card || isFavorite) return;
		const { id, type } = card;
		onClose();
		const { cards, inventory } = telegramTrpc.telegram;
		(type ? inventory.saveProfile.mutate(type === 'album' ? { favoriteAlbumId: id } : { favoriteSongId: id }) : cards.setFavorite.mutate({ id })).catch(saveFailed);
	}

	function toggleWishlist() {
		if (!card) return;
		const { wishlistAdd, wishlistRemove } = telegramTrpc.telegram[kind];
		(onWishlist ? wishlistRemove : wishlistAdd).mutate({ id: card.id }).catch(saveFailed);
		onClose();
	}

	function toggleTradable() {
		if (!card) return;
		telegramTrpc.telegram[kind].setTradable.mutate({ id: card.id, tradable: !tradable }).catch(saveFailed);
		onClose();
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
</script>

<Actions opened={!!card} onBackdropClick={onClose}>
	<ActionsGroup>
		<ActionsLabel class="{clip ? 'h-34' : 'h-30'} w-full">
			{#if card}
				<div class="flex flex-col items-center justify-center gap-2 h-full w-full">
					{#if card.imageUrl}
						<div class="relative">
							<img src={assetUrl(card.imageUrl)} alt={card.name} class="ios:rounded-lg material:rounded {shapeOf(card)} w-15 object-cover {readOnly && isLocked(card) ? 'grayscale opacity-60' : ''}" />
							{#if isLocked(card)}
								<span class="absolute -top-1 -right-1 text-xs" title={t.cards.notTradable}>🚫</span>
							{/if}
						</div>
					{/if}
					<span>{emojiOf(card)} {card.name}{card.artistName ? ` · ${card.artistName}` : ''}</span>
					{#if clip}<span class="text-xs">{t.discoteca.clipCredit}</span>{/if}
				</div>
			{/if}
		</ActionsLabel>
		{#if clip}
			<ActionsButton onClick={togglePlay}>{playing ? t.discoteca.stop : t.discoteca.play}</ActionsButton>
		{/if}
		<ActionsButton onClick={copyId}>{words.copyId}</ActionsButton>
		{#if !readOnly}
			<ActionsButton onClick={toggleWishlist}>
				{onWishlist ? t.cards.removeWish : t.cards.addWish}
			</ActionsButton>
			{#if market.enabled && card && !owned}<ActionsButton onClick={() => { const item = card!; onClose(); findTrade(item); }}>{t.market.find}</ActionsButton>{/if}
			{#if owned}
				<ActionsButton onClick={setFavorite}>
					{isFavorite ? words.isFavorite : words.favorite}
				</ActionsButton>
				<ActionsButton onClick={toggleTradable}>
					{tradable ? t.cards.markNotTradable : t.cards.markTradable}
				</ActionsButton>
				<ActionsButton onClick={() => (confirmOpen = true)} colors={{ textIos: 'text-red-500', textMaterial: 'text-red-500' }}>{words.deleteCard}</ActionsButton>
			{/if}
		{/if}
	</ActionsGroup>
	<ActionsGroup>
		<ActionsButton onClick={onClose}>{t.common.cancel}</ActionsButton>
	</ActionsGroup>
</Actions>

<DiscardConfirmDialog
	opened={confirmOpen}
	cards={card ? [card] : []}
	confirming={discarding}
	onConfirm={discard}
	onCancel={() => (confirmOpen = false)}
/>
