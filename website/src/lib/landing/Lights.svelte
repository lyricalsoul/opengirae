<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { SiteTexts } from '#lib/i18n.ts';

	// runs before the page paints, so a dark visitor never sees a white flash
	const THEME = `<script>{let t;try{t=localStorage.theme}catch{}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')}<\/script>`;

	let { shown = true }: { shown?: boolean } = $props();
	const text = $derived((page.data.site as SiteTexts).header);
	let dark = $state<boolean>();

	onMount(() => {
		dark = document.documentElement.dataset.theme === 'dark';
	});

	function switchLight() {
		dark = !dark;
		const theme = dark ? 'dark' : 'light';
		document.documentElement.dataset.theme = theme;
		try {
			localStorage.theme = theme;
		} catch {
			// storage is blocked, so the choice lasts until the page closes
		}
	}
</script>

<svelte:head>{@html THEME}</svelte:head>

{#if shown}<button onclick={switchLight}>{dark === undefined ? '' : dark ? text.lightsOn : text.lightsOff}</button>{/if}
