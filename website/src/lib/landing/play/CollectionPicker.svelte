<script lang="ts">
	import { page } from '$app/state';
	import { fill, plural, type Locale } from '@girae/i18n';
	import { HTML_LANG, type SiteTexts } from '#lib/i18n.ts';
	import { telegramTrpc } from '#lib/trpc/telegramClient.ts';
	import Picker from './Picker.svelte';

	type Collection = { id: number; name: string; imageUrl: string | null; categoryName: string; cardCount: number };
	let { onpick, onclose }: { onpick: (collection: Collection) => void; onclose: () => void } = $props();
	const locale = $derived(page.data.locale as Locale);
	const t = $derived((page.data.site as SiteTexts).prestige);
	const below = (c: Collection) => `${c.categoryName}, ${fill(plural(locale, t.cards, c.cardCount), { count: c.cardCount.toLocaleString(HTML_LANG[locale]) })}`;
</script>

<Picker title={t.pick} search={t.search} none={t.noneFound} {below} load={(opts) => telegramTrpc.telegram.prestige.collections.query(opts)} {onpick} {onclose} />
