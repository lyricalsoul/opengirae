<script lang="ts">
	import { Segmented, SegmentedButton } from 'konsta/svelte';
	import { shelf } from '$lib/app/shelf.svelte';
	import { t } from '$lib/app/texts';
</script>

<Segmented strong class="w-44!">
	<SegmentedButton class="text-[13px]!" active={shelf.kind === 'cards'} onClick={() => (shelf.kind = 'cards')}>{t.cards.title}</SegmentedButton>
	<SegmentedButton class="text-[13px]!" active={shelf.kind === 'discoteca'} onClick={() => (shelf.kind = 'discoteca')}>{t.discoteca.title}</SegmentedButton>
</Segmented>
