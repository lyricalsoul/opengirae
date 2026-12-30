<script lang="ts">
	import { Toast } from 'konsta/svelte';
	import { toasts } from '#lib/stores/toast.svelte.ts';

	let latest = $derived(toasts.at(-1));
</script>

<Toast position="center" opened={!!latest} class="bottom-safe-20!" role="status">{latest?.message ?? ''}</Toast>
