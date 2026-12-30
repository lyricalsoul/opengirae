<script lang="ts">
	import { fill } from '@girae/i18n';
	import { localized } from '#lib/i18n.ts';
	import Meta from '#lib/Meta.svelte';
	import Header from '#lib/landing/Header.svelte';
	import Profile from '#lib/landing/play/Profile.svelte';
	import '#lib/landing/play/play.css';

	// what anyone sees at girae.io/@name. nothing here leads to /beta
	let { data } = $props();
	const t = $derived(data.site.profile);
	const links = $derived([{ href: localized('/guia', data.locale), label: data.site.header.guide }]);
</script>

<!-- the player chose to be seen by who has the address, which isn't the same as being in a search engine -->
<svelte:head><meta name="robots" content="noindex" /></svelte:head>
<Meta title="{data.name} (@{data.handle})" description={fill(t.public.description, { name: data.name })} preview="home" />
<div class="app">
	<Header {links} />
	<main><Profile shown={data.shown} name={data.name} face={data.face} handle={data.handle} mine={false} /></main>
</div>
