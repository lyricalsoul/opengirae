<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Account from '#lib/landing/account/Account.svelte';

	let { data } = $props();
	const t = $derived(data.site.account);
</script>

<Meta title={t.photo.heading} description={t.description} preview="home" />
<Account me={data.me} />
