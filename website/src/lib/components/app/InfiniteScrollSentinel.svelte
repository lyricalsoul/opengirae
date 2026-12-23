<script lang="ts">
	import { Preloader } from 'konsta/svelte';
	import LoadError from './LoadError.svelte';

	let { list }: {
		list: { hasMore: boolean; loading: boolean; error: unknown; loadMore: () => void; retry: () => void };
	} = $props();

	let sentinel = $state<HTMLDivElement>();

	$effect(() => {
		// observing again after each page matters: a sentinel that never left the screen reports nothing new
		if (!list.hasMore || list.loading || !sentinel) return;

		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting) list.loadMore();
			},
			{ rootMargin: '200px' },
		);
		observer.observe(sentinel);

		return () => observer.disconnect();
	});
</script>

{#if list.error}
	<LoadError onRetry={list.retry} />
{:else}
	<div bind:this={sentinel} class="flex h-8 w-full items-center justify-center">
		{#if list.loading}<Preloader />{/if}
	</div>
{/if}
