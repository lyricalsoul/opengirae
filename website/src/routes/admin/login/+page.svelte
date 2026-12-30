<script lang="ts">
	import { authClient } from '#lib/client/auth-client.ts';
	import Button from '#lib/components/Button.svelte';

	function signIn() {
		authClient.signIn.social({ provider: 'oidc', callbackURL: '/admin' });
	}
</script>

<div class="flex min-h-screen w-full items-center justify-center p-8">
	<div>
		<h1 class="text-ink mb-4 text-2xl font-bold">Painel da Giraê</h1>
		<Button onclick={signIn}>Entrar</Button>
	</div>
</div>
