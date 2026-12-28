<script lang="ts">
	import { eventState } from '@girae/database/eventRules';

	let { event }: { event: Parameters<typeof eventState>[0] } = $props();

	const BADGES = {
		scheduled: { label: 'Agendado', style: 'bg-yellow/15 text-yellow' },
		active: { label: 'Ativo', style: 'bg-cyan/15 text-cyan' },
		ended: { label: 'Encerrado', style: 'bg-bg-soft text-ink-dim' }
	};
	const badge = $derived(BADGES[eventState(event)!]);
</script>

<span class="rounded-full px-2.5 py-1 text-xs font-semibold {badge.style}">{badge.label}</span>
