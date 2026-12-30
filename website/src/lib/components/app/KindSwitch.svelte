<script lang="ts">
	import { SegmentedButton } from 'konsta/svelte';
	import Segments from './Segments.svelte';
	import { shelf } from '#lib/app/shelf.svelte.ts';
	import { t } from '#lib/app/texts.ts';
</script>

<Segments class="w-48! h-11">
	<SegmentedButton class="h-9!" active={shelf.kind === 'cards'} onClick={() => (shelf.kind = 'cards')}>{t.cards.title}</SegmentedButton>
	<SegmentedButton class="h-9!" active={shelf.kind === 'discoteca'} onClick={() => (shelf.kind = 'discoteca')}>{t.discoteca.title}</SegmentedButton>
</Segments>
