<script lang="ts">
	import { untrack } from 'svelte';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

	let { data } = $props();

	// dates are dates in the first load and texts in the ones after
	type Row = (typeof data)['accounts']['rows'][number] | Awaited<ReturnType<ReturnType<typeof trpc>['webAccounts']['list']['query']>>['rows'][number];
	type Status = Row['account']['status'];
	type Related = Awaited<ReturnType<ReturnType<typeof trpc>['webAccounts']['related']['query']>>;

	const PAGE_SIZE = 50;
	const STATUS: Record<Status, string> = { pending: 'Esperando', approved: 'Liberadas', rejected: 'Recusadas' };
	const ONE: Record<Status, string> = { pending: 'esperando', approved: 'liberada', rejected: 'recusada' };
	const RISK: Record<Exclude<Row['risk'], 'none'>, { label: string; color: string }> = {
		look: { label: 'Olhar com calma', color: 'bg-yellow/15 text-yellow' },
		repeated: { label: 'Parece repetida', color: 'bg-magenta/20 text-magenta' }
	};
	const SHARES: Record<string, string> = { device: 'mesmo aparelho', browser: 'navegador igual', network: 'mesma rede', email: 'e-mail parecido' };

	let status = $state<Status>('pending');
	let rows = $state<Row[]>(untrack(() => data.accounts.rows));
	let total = $state(untrack(() => data.accounts.total));
	let picked = $state<string>();
	let related = $state<Related>();
	let busy = $state(false);

	const open = $derived(rows.find((r) => r.account.id === picked) ?? rows[0]);
	const clear = $derived(rows.filter((r) => r.risk === 'none').map((r) => r.account.id));

	const when = (date: string | Date) => new Date(date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
	const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

	// each one with what it is worth, since a phone carrier puts thousands behind one address
	function signalsOf({ matches: m, leftBehind }: Row): string[] {
		return [
			m.device > 0 && `Mesmo aparelho de ${n(m.device, 'conta', 'contas')}. É o sinal mais forte.`,
			m.browser > 0 && m.network > 0 && 'Navegador igual e mesma rede de outra conta. Pode ser a mesma pessoa, ou alguém da casa com o mesmo celular.',
			m.network > 0 && `Mesma rede de ${n(m.network, 'conta', 'contas')}. Sozinho diz pouco: operadora de celular divide o mesmo IP entre muita gente.`,
			m.browser > 0 && m.network === 0 && `Navegador igual ao de ${n(m.browser, 'conta', 'contas')}, em outra rede. Celulares do mesmo modelo são iguais.`,
			m.email > 0 && `E-mail parecido com o de ${n(m.email, 'conta', 'contas')}.`,
			leftBehind > 4 && `${leftBehind} giros sem conta na mesma rede no dia anterior. Pode ser alguém tentando até vir um card bom.`
		].filter((s): s is string => !!s);
	}

	async function load(offset: number) {
		const result = await trpc().webAccounts.list.query({ status, limit: PAGE_SIZE, offset });
		const seen = new Set(offset ? rows.map((r) => r.account.id) : []);
		rows = [...(offset ? rows : []), ...result.rows.filter((r) => !seen.has(r.account.id))];
		total = result.total;
	}

	async function run(what: () => Promise<void>, failure: string) {
		if (busy) return;
		busy = true;
		try {
			await what();
		} catch {
			toast.error(failure);
		} finally {
			busy = false;
		}
	}

	const reload = () => run(() => load(0), 'Não foi possível carregar as contas');
	const more = () => run(() => load(rows.length), 'Não foi possível carregar mais contas');

	let asked = 0;
	$effect(() => {
		const id = open?.account.id;
		related = undefined;
		if (!id) return;
		const mine = ++asked;
		trpc().webAccounts.related.query({ id })
			.then((found) => { if (mine === asked) related = found; })
			.catch(() => { if (mine === asked) toast.error('Não foi possível buscar as contas ligadas'); });
	});

	// someone else of the staff may have been faster
	function settle(id: string, result: { ok: boolean }, done: string) {
		if (result.ok) toast.success(done);
		else toast.error('Outra pessoa da equipe já decidiu esta conta.');
		rows = rows.filter((r) => r.account.id !== id);
		total = Math.max(0, total - 1);
	}

	const approve = ({ account }: Row) => run(async () => settle(account.id, await trpc().webAccounts.approve.mutate({ id: account.id }), `Conta de ${account.displayName} liberada.`), 'Não foi possível liberar a conta');

	const reject = ({ account }: Row) => {
		if (!confirm(`Recusar ${account.displayName}? A pessoa receberá um e-mail. Você poderá liberar a conta depois, em Recusadas.`)) return;
		return run(async () => settle(account.id, await trpc().webAccounts.reject.mutate({ id: account.id }), `Conta de ${account.displayName} recusada.`), 'Não foi possível recusar a conta');
	};

	const forget = ({ account }: Row) => {
		if (!confirm(`Apagar os dados de ${account.displayName}? Use quando a própria pessoa pedir. Não será possível desfazer.`)) return;
		return run(async () => {
			if (!(await trpc().webAccounts.forget.mutate({ id: account.id }))) {
				toast.error('Esta conta já joga. Apague o jogador primeiro.');
				return;
			}
			settle(account.id, { ok: true }, 'Dados apagados.');
		}, 'Não foi possível apagar os dados');
	};

	const approveClear = () => {
		if (!confirm(`Liberar ${n(clear.length, 'conta', 'contas')} sem sinais?`)) return;
		return run(async () => {
			const { approved } = await trpc().webAccounts.approveClear.mutate({ ids: clear });
			toast.success(`${n(approved.length, 'conta liberada', 'contas liberadas')}.`);
			await load(0);
		}, 'Não foi possível liberar as contas');
	};
</script>

<div class="mb-6 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-ink text-2xl font-bold">Contas novas</h1>
	{#if status === 'pending' && clear.length > 0}
		<button class="btn" disabled={busy} onclick={approveClear}>Liberar {clear.length} sem sinais</button>
	{/if}
</div>

<div class="mb-4 flex items-center gap-2">
	<label class="text-ink-dim text-xs" for="status-filter">Estado</label>
	<select id="status-filter" class="field w-auto!" bind:value={status} onchange={reload}>
		{#each Object.entries(STATUS) as [value, label] (value)}<option {value}>{label}</option>{/each}
	</select>
</div>

{#if rows.length === 0}
	<p class="text-ink-dim text-sm">Nenhuma conta aqui.</p>
{:else}
	<div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
		<div>
			<ul class="border-line bg-panel divide-line divide-y overflow-hidden rounded-2xl border">
				{#each rows as row (row.account.id)}
					<li>
						<button class={['flex w-full items-center gap-4 px-4 py-3 text-left text-sm', row === open ? 'bg-bg-soft' : 'hover:bg-bg-soft/60']} aria-pressed={row === open} onclick={() => (picked = row.account.id)}>
							<span class="min-w-0 flex-1">
								<span class="text-ink block truncate font-semibold">{row.account.displayName}</span>
								<span class="text-ink-dim block truncate text-xs">{row.account.email}</span>
							</span>
							{#if row.risk !== 'none'}<span class={['rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap', RISK[row.risk].color]}>{RISK[row.risk].label}</span>{/if}
							<span class="text-ink-dim hidden text-xs whitespace-nowrap sm:block">{when(row.account.createdAt)}</span>
						</button>
					</li>
				{/each}
			</ul>
			<div class="text-ink-dim mt-3 flex items-center justify-between text-xs">
				<span>Mostrando {rows.length} de {total}</span>
				{#if rows.length < total}<button class="btn btn-ghost" disabled={busy} onclick={more}>Carregar mais</button>{/if}
			</div>
		</div>

		{#if open}
			<section class="border-line bg-panel rounded-2xl border p-5 text-sm" aria-label={open.account.displayName}>
				<h2 class="text-ink text-lg font-bold break-words">{open.account.displayName}</h2>
				{#if open.account.handle}<p class="text-ink font-semibold break-all">@{open.account.handle}</p>{/if}
				<p class="text-ink-dim break-all">{open.account.email}</p>
				<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
					<dt class="text-ink-dim">Primeiro card</dt>
					<dd class="text-ink">{open.cardName ? `${open.rarityEmoji} ${open.cardName}` : 'Outro será sorteado'}</dd>
					<dt class="text-ink-dim">Aparelho</dt>
					<dd class="text-ink">{open.account.device}</dd>
					<dt class="text-ink-dim">Idioma</dt>
					<dd class="text-ink">{open.account.language}</dd>
					{#if open.account.decidedAt}
						<dt class="text-ink-dim">Decisão</dt>
						<dd class="text-ink break-words">{open.account.decidedBy}, {when(open.account.decidedAt)}</dd>
					{/if}
				</dl>

				<h3 class="text-ink-dim mt-5 mb-2 text-xs font-semibold">Sinais</h3>
				{#each signalsOf(open) as signal (signal)}<p class="bg-bg-soft text-ink mb-2 rounded-lg p-3">{signal}</p>{:else}<p class="text-ink">Nenhum</p>{/each}

				{#if related?.length}
					<h3 class="text-ink-dim mt-5 mb-2 text-xs font-semibold">Contas ligadas</h3>
					<ul>
						{#each related as other (other.id)}
							<li class="border-line border-t py-2">
								<span class="text-ink font-semibold break-words">{other.displayName}</span>
								<span class={other.isBanned ? 'text-magenta' : 'text-ink-dim'}>{other.isBanned ? 'banida' : ONE[other.status]}</span>
								<span class="text-ink-dim block text-xs break-all">{other.email}</span>
								<span class="text-ink-dim block text-xs">{other.shares.map((s) => SHARES[s]).join(', ')}</span>
							</li>
						{/each}
					</ul>
				{/if}

				<div class="mt-5 flex flex-wrap gap-2">
					{#if status !== 'approved'}<button class="btn bg-cyan! text-bg!" disabled={busy} onclick={() => approve(open)}>Liberar</button>{/if}
					{#if status === 'pending'}<button class="btn" disabled={busy} onclick={() => reject(open)}>Recusar</button>{/if}
					<button class="btn btn-danger" disabled={busy} onclick={() => forget(open)}>Apagar dados</button>
				</div>
			</section>
		{/if}
	</div>
{/if}
