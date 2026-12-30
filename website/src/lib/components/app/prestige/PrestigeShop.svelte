<script lang="ts" module>
	import type { UpgradeLevels } from '@girae/database/prestigeRules';

	export type Design = { id: number; title: string; description: string; itemURL: string; price: number; owned: boolean };
	export type Shop = { prestige: number; maxDraws: number; levels: UpgradeLevels; designs: Design[]; boosted: { id: number; name: string; imageUrl: string | null } | null };
</script>

<script lang="ts">
	import { BlockFooter, BlockTitle, List, ListItem } from 'konsta/svelte';
	import { shownEffect, UPGRADE_IDS, upgradePrice, type UpgradeId } from '@girae/database/prestigeRules';
	import { fill, t } from '#lib/app/texts.ts';
	import { bgImage } from '#lib/css.ts';

	let { shop, onOpen }: { shop: Shop; onOpen: (what: UpgradeId | Design) => void } = $props();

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
<BlockTitle>{t.prestige.designs}</BlockTitle>
<List strong outline>
	{#each shop.designs as design (design.id)}
		<ListItem
			link={!design.owned}
			title={design.title}
			subtitle={design.description}
			after={design.owned ? t.store.owned : `${design.price} 🌀`}
			onClick={() => { if (!design.owned) onOpen(design); }}
		>
			{#snippet media()}<div class="aspect-3/2 w-24 rounded-lg bg-cover bg-center" style={bgImage(design.itemURL)}></div>{/snippet}
		</ListItem>
	{/each}
</List>
