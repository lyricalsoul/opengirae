<script lang="ts">
	import Meta from '#lib/Meta.svelte';
	import Account from '#lib/landing/account/Account.svelte';

	let { data } = $props();
	const t = $derived(data.site.account);
</script>

<Meta title={t.title} description={t.description} preview="home" />
<Account isNew={true} open={data.open} providers={data.providers} />
