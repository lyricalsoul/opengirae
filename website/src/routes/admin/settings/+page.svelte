<script lang="ts">
	import { trpc } from '$lib/trpc/client';
	import { toast } from '$lib/stores/toast.svelte';

	let { data } = $props();

	const switches = $state([
		{
			title: 'Ativar Discoteca',
			help: 'Quando desativado, não é possível girar álbuns ou singles.',
			enabled: data.state.enableDiscoteca,
			save: (enabled: boolean) => trpc().settings.setDiscotecaEnabled.mutate({ enabled }),
			on: 'Discoteca ativada',
			off: 'Discoteca desativada'
		},
		{
			title: 'Ativar Leilões',
			help: 'Interruptor de emergência - desativar bloqueia leilões e lances novos na hora, sem precisar de deploy. Leilões já a decorrer continuam a fechar normalmente. A taxa de venda fica na página Economia.',
			enabled: data.economyState.auctionsEnabled,
			save: (enabled: boolean) => trpc().economy.setAuctionsEnabled.mutate({ enabled }),
			on: 'Leilões ativados',
			off: 'Leilões desativados'
		},
		{
			title: 'Ativar Troca universal',
			help: 'Abre o Mercado de trocas no app e em /trocas. Quando desativado, a bot não procura trocas nem envia mensagens sobre elas.',
			enabled: data.state.enableTradeMarket,
			save: (enabled: boolean) => trpc().settings.setTradeMarketEnabled.mutate({ enabled }),
			on: 'Troca universal ativada',
			off: 'Troca universal desativada'
		},
		{
			title: 'Ativar Prestígio',
			help: 'Abre /ascender, /prestigio e a seção Prestígio da Loja. Quando desativado, as melhorias já compradas continuam valendo.',
			enabled: data.state.enablePrestige,
			save: (enabled: boolean) => trpc().settings.setPrestigeEnabled.mutate({ enabled }),
			on: 'Prestígio ativado',
			off: 'Prestígio desativado'
		},
		{
			title: 'Aceitar contas novas pelo site',
			help: 'Abre o cadastro por e-mail em /beta/criar. Quando desativado, quem já tem conta ainda poderá entrar, e os pedidos já feitos continuarão na página de contas.',
			enabled: data.state.enableWebSignUps,
			save: (enabled: boolean) => trpc().settings.setWebSignUpsEnabled.mutate({ enabled }),
			on: 'Cadastro pelo site aberto',
			off: 'Cadastro pelo site fechado'
		},
		{
			title: 'Atualizar notificações na hora',
			help: 'As páginas em /beta mostram uma notificação nova sem recarregar. Precisa do serviço live e de LIVE_URL no site. Quando desativado, o número só muda ao abrir uma página.',
			enabled: data.state.enableLive,
			save: (enabled: boolean) => trpc().settings.setLiveEnabled.mutate({ enabled }),
			on: 'Notificações na hora ativadas',
			off: 'Notificações na hora desativadas'
		}
	]);

	async function toggle(option: (typeof switches)[number]) {
		const next = !option.enabled;
		option.enabled = next;
		try {
			await option.save(next);
			toast.success(next ? option.on : option.off);
		} catch {
			option.enabled = !next;
			toast.error('Falha ao atualizar a configuração');
		}
	}
</script>

<h1 class="text-ink mb-6 text-2xl font-bold">Configurações</h1>

<div class="grid max-w-md grid-cols-1 gap-6">
	{#each switches as option (option.title)}
		<div class="border-line bg-panel rounded-xl border p-5">
			<label class="text-ink flex items-center justify-between gap-4 text-sm font-medium">
				{option.title}
				<input type="checkbox" checked={option.enabled} onchange={() => toggle(option)} />
			</label>
			<p class="text-ink-dim mt-2 text-xs">{option.help}</p>
		</div>
	{/each}
</div>
