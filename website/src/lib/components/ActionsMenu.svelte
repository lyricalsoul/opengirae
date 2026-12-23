<script lang="ts" module>
	export interface Action {
		label: string;
		onSelect: () => void;
		danger?: boolean;
	}
</script>

<script lang="ts">
	import { DropdownMenu } from 'bits-ui';

	let { actions }: { actions: Action[] } = $props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="border-line bg-panel text-ink-dim hover:text-ink hover:bg-bg-soft flex h-7 w-7 items-center justify-center rounded-lg border"
		aria-label="Ações"
		onclick={(e) => e.stopPropagation()}
	>
		⋮
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content class="menu-content" sideOffset={4} align="end">
			{#each actions as { label, onSelect, danger } (label)}
				<DropdownMenu.Item {onSelect} class={['menu-item', danger && 'menu-item-danger']}>{label}</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
