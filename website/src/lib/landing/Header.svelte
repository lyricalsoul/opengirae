<script lang="ts">
	import { onMount } from 'svelte';
	import './landing.css';
	import mark from './art/mark.svg?url';

	// runs before the page paints, so a dark visitor never sees a white flash
	const THEME = `<script>{let t;try{t=localStorage.theme}catch{}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')}<\/script>`;

	let { link }: { link: { href: string; label: string } } = $props();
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

<header>
	<a href="/" aria-label="giraê" class="ink"><img src={mark} alt="" width="619" height="301" /></a>
	<nav aria-label="Principal">
		<a href={link.href}>{link.label}</a>
		<button onclick={switchLight}>{dark === undefined ? '' : dark ? 'Acender a luz' : 'Apagar a luz'}</button>
	</nav>
</header>
