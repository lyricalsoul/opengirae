<script lang="ts">
	import { Button } from 'konsta/svelte';
	import { t } from '#lib/app/texts.ts';

	let { onRetry, message = t.common.loadFailed }: { onRetry: () => void; message?: string } = $props();
</script>

<div class="flex flex-col items-center gap-4 p-8 text-center text-black/55 dark:text-white/55">
	<p>{message}</p>
	<Button rounded class="w-auto px-6" onClick={onRetry}>{t.common.retry}</Button>
</div>
