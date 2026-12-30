<script lang="ts">
	import Meta from '$lib/Meta.svelte';
	import Account from '$lib/landing/account/Account.svelte';

	let { data } = $props();
	const t = $derived(data.site.account);
</script>

<Meta title={t.enterTitle} description={t.description} preview="home" />
<Account isNew={false} open={data.open} providers={data.providers} />
