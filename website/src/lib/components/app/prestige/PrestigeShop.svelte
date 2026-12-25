<script lang="ts" module>
	import type { UpgradeLevels } from '@girae/database/prestigeRules';

	export type Shop = { prestige: number; maxDraws: number; levels: UpgradeLevels; ownsEdgy: boolean; boosted: { id: number; name: string; imageUrl: string | null } | null };
</script>

<script lang="ts">
	import { BlockFooter, List, ListItem } from 'konsta/svelte';
	import { EDGY_PRICE, shownEffect, UPGRADE_IDS, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules';
	import { fill, t } from '$lib/app/texts';

	let { shop, onOpen }: { shop: Shop; onOpen: (what: UpgradeId | 'edgy') => void } = $props();

	function status(id: UpgradeId) {
		const level = shop.levels[id];
		const texts = t.prestige.upgrades[id];
		const what = id === 'boost' && level ? shop.boosted?.name ?? texts.none : fill(level ? texts.value : texts.none, { value: shownEffect(id, level, shop) });
		return level ? `${fill(t.prestige.level, { level })} · ${what}` : what;
	}
	function price(id: UpgradeId) {
		const next = upgradePrice(id, shop.levels[id]);
		return next === undefined ? t.prestige.last : `${next} 🌀`;
	}
</script>

<BlockFooter class="mt-0!">{shop.prestige ? t.prestige.kept : t.prestige.howToGet}</BlockFooter>
<List strong outline>
	{#each UPGRADE_IDS as id (id)}
		<ListItem link title={t.prestige.upgrades[id].name} subtitle={status(id)} after={price(id)} onClick={() => onOpen(id)} />
	{/each}
</List>
<List strong outline>
	<ListItem
		link={!shop.ownsEdgy}
		title={t.prestige.edgy}
		subtitle={t.prestige.edgyLine}
		after={shop.ownsEdgy ? t.store.owned : `${EDGY_PRICE} 🌀`}
		onClick={() => { if (!shop.ownsEdgy) onOpen('edgy'); }}
	/>
</List>
