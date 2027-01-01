<script lang="ts">
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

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
			help: 'Quando desativado, ninguém abre leilão nem dá lance. Os leilões em andamento terminam normalmente. A taxa de venda fica na página Economia.',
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
		},
		{
			title: 'Ativar bate-papo',
			help: 'Abre as conversas entre jogadores em /beta/bate-papo. Precisa de "Atualizar notificações na hora". Quando desativado, as conversas ficam guardadas.',
			enabled: data.state.enableChat,
			save: (enabled: boolean) => trpc().settings.setChatEnabled.mutate({ enabled }),
			on: 'Bate-papo ativado',
			off: 'Bate-papo desativado'
		},
		{
			title: 'Ativar salas do bate-papo',
			help: 'Uma sala para todo mundo e uma para cada categoria. Só funciona com o bate-papo ativado.',
			enabled: data.state.enableChatRooms,
			save: (enabled: boolean) => trpc().settings.setChatRoomsEnabled.mutate({ enabled }),
			on: 'Salas ativadas',
			off: 'Salas desativadas'
		}
	]);

	// svelte-ignore state_referenced_locally
	const rooms = $state(data.rooms);
	async function toggleRoom(room: (typeof rooms)[number]) {
		const isClosed = !room.isClosed;
		try {
			await trpc().chat.setClosed.mutate({ id: room.id, isClosed });
			room.isClosed = isClosed;
			toast.success(isClosed ? 'Sala fechada' : 'Sala aberta');
		} catch {
			toast.error('Não foi possível mudar a sala');
		}
	}

	async function toggle(option: (typeof switches)[number]) {
		const next = !option.enabled;
		option.enabled = next;
		try {
			await option.save(next);
			toast.success(next ? option.on : option.off);
		} catch {
			option.enabled = !next;
			toast.error('Não foi possível atualizar a configuração');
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

{#if rooms.length}
	<h2 class="text-ink mt-10 mb-3 text-lg font-bold">Salas do bate-papo</h2>
	<div class="border-line bg-panel max-w-md rounded-xl border px-5 py-2">
		{#each rooms as room (room.id)}
			<div class="flex items-center justify-between gap-4 py-2 text-sm">
				<div class="min-w-0">
					<p class="text-ink font-medium break-words">{room.name ?? 'Todo mundo'}</p>
					<p class="text-ink-dim text-xs">{room.isClosed ? 'Fechada' : `${room.today.toLocaleString('pt-BR')} ${room.today === 1 ? 'mensagem' : 'mensagens'} em 24 horas`}</p>
				</div>
				<button class={['btn', room.isClosed ? 'btn-ghost' : 'btn-danger']} onclick={() => toggleRoom(room)}>{room.isClosed ? 'Abrir' : 'Fechar'}</button>
			</div>
		{/each}
	</div>
{/if}
