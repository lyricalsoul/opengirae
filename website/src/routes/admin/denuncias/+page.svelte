<script lang="ts">
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { MAX_BAN_REASON, MUTE_DAYS, type ReportReason } from '@girae/database/reportRules';
	import Modal from '#lib/components/Modal.svelte';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';

	let { data } = $props();

	type Reports = ReturnType<typeof trpc>['reports'];
	// dates are dates in the first load and texts in the ones after
	type Row = (typeof data)['first']['rows'][number] | Awaited<ReturnType<Reports['list']['query']>>['rows'][number];
	type Detail = NonNullable<Awaited<ReturnType<Reports['detail']['query']>>>;
	type Decision = Parameters<Reports['decide']['mutate']>[0]['decision'];

	const REASONS: Record<ReportReason, string> = { scam: 'Golpe ou spam', offense: 'Ofensa ou ameaça', sexual: 'Conteúdo sexual', other: 'Outro motivo' };
	const PLATFORMS: Record<string, string> = { telegram: 'Telegram', discord: 'Discord', web: 'e-mail' };

	let status = $state<'open' | 'done'>('open');
	let rows = $state<Row[]>(untrack(() => data.first.rows));
	let total = $state(untrack(() => data.first.total));
	let picked = $state<number>();
	let withId = $state<number>();
	let detail = $state<Detail>();
	let busy = $state(false);
	let muting = $state(false);
	let banning = $state(false);
	let days = $state<(typeof MUTE_DAYS)[number]>(7);
	let reason = $state('');

	const openId = $derived(rows.find((r) => r.id === picked)?.id ?? rows[0]?.id);

	const num = (n: number) => n.toLocaleString('pt-BR');
	const n = (count: number, one: string, many: string) => `${num(count)} ${count === 1 ? one : many}`;
	const day = (at: Date | string) => new Date(at).toLocaleDateString('pt-BR');
	const when = (at: Date | string) => {
		const date = new Date(at);
		const time = date.toLocaleTimeString('pt-BR', { timeStyle: 'short' });
		const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
		return ago === 0 ? `hoje, ${time}` : ago === 1 ? `ontem, ${time}` : `${day(date)}, ${time}`;
	};
	const actionOf = (h: Detail['history'][number]) => ({ ignore: 'Denúncia ignorada', mute: `Silenciar por ${n(h.days ?? 0, 'dia', 'dias')}`, ban: 'Banir' })[h.action];
	const giftOf = (m: Detail['talk'][number]) => (m.coins !== null ? n(m.coins, 'moeda', 'moedas') : m.cards.map((c) => `${c.count}x ${c.name}`).join(', '));
	const pastOf = (r: Detail['reporters'][number]) => (r.before ? `${n(r.before, 'denúncia', 'denúncias')} antes, ${n(r.accepted, 'aceita', 'aceitas')}` : 'Primeira denúncia');

	async function load(offset: number) {
		const result = await trpc().reports.list.query({ open: status === 'open', offset });
		const seen = new Set(offset ? rows.map((r) => r.id) : []);
		rows = [...(offset ? rows : []), ...result.rows.filter((r) => !seen.has(r.id))];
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

	let asked = 0;
	async function read(id: number, other?: number) {
		const mine = ++asked;
		try {
			const found = await trpc().reports.detail.query({ id, withId: other });
			if (mine === asked) detail = found ?? undefined;
		} catch {
			if (mine === asked) toast.error('Não foi possível abrir a denúncia');
		}
	}
	$effect(() => {
		if (detail?.user.id !== openId) detail = undefined;
		if (openId) void read(openId, withId);
	});

	const choose = (id: number) => {
		picked = id;
		withId = undefined;
	};
	const reload = () => run(async () => {
		withId = undefined;
		await load(0);
	}, 'Não foi possível carregar as denúncias');
	const more = () => run(() => load(rows.length), 'Não foi possível carregar mais denúncias');

	const decide = (decision: Decision, done: string) => run(async () => {
		if (!detail) return;
		muting = banning = false;
		const { id } = detail.user;
		if (await trpc().reports.decide.mutate({ id, decision, upTo: detail.newest })) toast.success(done);
		else toast.error('Outra pessoa da equipe já respondeu esta denúncia.');
		withId = undefined;
		await load(0);
		// a new report may have come meanwhile, and then they are still on the list
		if (rows.some((r) => r.id === id)) await read(id);
		await refreshAll();
	}, 'Não foi possível salvar a resposta');

	const unmute = () => run(async () => {
		if (!detail) return;
		await trpc().reports.unmute.mutate({ id: detail.user.id });
		toast.success('A pessoa pode mandar mensagens de novo.');
		await read(detail.user.id, withId);
	}, 'Não foi possível tirar o silêncio');

	const takeDown = (id: number) => run(async () => {
		if (!detail) return;
		await trpc().chat.takeDown.mutate({ id });
		toast.success('Mensagem apagada.');
		await read(detail.user.id, withId);
	}, 'Não foi possível apagar a mensagem');

	const removePhoto = () => run(async () => {
		if (!detail) return;
		await trpc().users.removePhoto.mutate({ userId: detail.user.id });
		toast.success('Foto removida.');
		await read(detail.user.id, withId);
	}, 'Não foi possível remover a foto');
</script>

{#snippet fact(name: string, value: string)}
	<div class="flex justify-between gap-4 py-1"><dt class="text-ink-dim">{name}</dt><dd class="text-ink text-right">{value}</dd></div>
{/snippet}

<h1 class="text-ink mb-5 text-2xl font-bold">Denúncias</h1>

<div class="grid items-start gap-5 lg:grid-cols-[14.5rem_minmax(0,1fr)]">
	<div>
		<select class="field mb-3" aria-label="Estado" bind:value={status} onchange={reload}>
			<option value="open">Abertas</option>
			<option value="done">Respondidas</option>
		</select>
		{#if rows.length}
			<ul class="border-line bg-panel divide-line divide-y overflow-hidden rounded-2xl border">
				{#each rows as row (row.id)}
					<li>
						<button class={['w-full px-4 py-3 text-left text-sm', row.id === openId ? 'bg-bg-soft' : 'hover:bg-bg-soft/60']} aria-pressed={row.id === openId} onclick={() => choose(row.id)}>
							<span class="text-ink block truncate font-semibold">{row.name}</span>
							<span class="text-ink block text-[0.8125rem]">{REASONS[row.reason]}</span>
							<span class="text-ink-dim block text-xs">{n(row.count, 'denúncia', 'denúncias')}, {when(row.at)}</span>
						</button>
					</li>
				{/each}
			</ul>
			{#if rows.length < total}<button class="btn btn-ghost mt-3" disabled={busy} onclick={more}>Carregar mais</button>{/if}
		{:else}
			<p class="text-ink-dim text-sm">{status === 'open' ? 'Nenhuma denúncia aberta.' : 'Nenhuma denúncia respondida.'}</p>
		{/if}
	</div>

	{#if detail}
		{const { user, about, other } = $derived(detail)}
		<div class="grid min-w-0 gap-5 text-sm">
			<div class="box flex flex-wrap items-center gap-4">
				{#key user.id}<img src={user.avatarUrl} alt="" class="bg-bg-soft size-13 rounded-full object-cover" onerror={(e) => ((e.currentTarget as HTMLElement).style.visibility = 'hidden')} />{/key}
				<div class="min-w-0 flex-1">
					<h2 class="text-ink text-xl font-bold break-words">{user.name}</h2>
					<p class="text-ink-dim">
						Conta {user.id}, <a class="underline" href="/admin/users?q={encodeURIComponent(user.name)}">ver em Usuários</a>{#if user.ownPhoto}, <button class="underline" disabled={busy} onclick={removePhoto}>remover a foto</button>{/if}
					</p>
					{#if user.isBanned}<p class="text-magenta">Banida{user.bannedAt ? ` desde ${day(user.bannedAt)}` : ''}</p>{/if}
					{#if user.mutedUntil}<p class="text-yellow">Sem poder mandar mensagens até {day(user.mutedUntil)}. <button class="underline" disabled={busy} onclick={unmute}>Liberar</button></p>{/if}
				</div>
				{#if detail.isOpen}
					<div class="flex gap-2">
						<button class="btn" disabled={busy} onclick={() => decide({ action: 'ignore' }, 'Denúncia ignorada.')}>Ignorar</button>
						<button class="btn" disabled={busy} onclick={() => (muting = true)}>Silenciar</button>
						{#if !user.isBanned}<button class="btn btn-danger" disabled={busy} onclick={() => { reason = REASONS[detail!.reporters[0]!.reason]; banning = true; }}>Banir</button>{/if}
					</div>
				{/if}
			</div>

			<div class="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
				<div class="grid gap-5">
					{#each detail.chats as chat (chat.id)}
						<section class="box">
							<h3>{chat.isPrivate ? 'Conversa privada' : `Sala ${chat.room ?? 'Todo mundo'}`}<span>10 antes e 10 depois da denunciada</span></h3>
							{#each chat.messages as m (m.id)}
								<div class="mb-3">
									<p class="text-ink-dim mb-1 text-xs">{#if m.reported}<b class="text-magenta">Denunciada.</b>{' '}{/if}{m.name}, {when(m.at)}{m.hidden ? ', apagada' : ''}</p>
									<div class="flex items-center gap-3">
										<p class={['bg-bg-soft min-w-0 flex-1 rounded-lg px-3 py-2.5 break-words', m.hidden ? 'text-ink-dim' : 'text-ink', m.reported && 'outline-magenta outline-2']}>{m.text}{#if m.cards.length}{m.text ? ' ' : ''}<span class="text-ink-dim">[{m.cards.join(', ')}]</span>{/if}</p>
										{#if m.userId === user.id && !m.hidden}<button class="btn btn-danger flex-none" disabled={busy} onclick={() => takeDown(m.id)}>Apagar</button>{/if}
									</div>
								</div>
							{/each}
						</section>
					{/each}
					{#if detail.talk.length}
					<section class="box">
						<h3>Mensagens entre {user.name} e {other?.name}<span>{num(detail.talk.length)} no total</span></h3>
						{#each detail.talk as m (m.id)}
							<div class={['mb-3', m.theirs ? 'ml-12' : 'mr-12']}>
								<p class={['bg-bg-soft text-ink rounded-lg px-3 py-2.5 break-words', m.reported && 'outline-magenta outline-2']}>{m.text}</p>
								<p class="text-ink-dim mt-1 text-xs">{#if m.reported}<b class="text-magenta">Denunciada.</b>{' '}{/if}{m.theirs ? other?.name : user.name}{giftOf(m) ? `, com ${giftOf(m)}` : ''}, {when(m.at)}</p>
							</div>
						{/each}
					</section>
					{/if}
					{#if detail.same.length}
						<section class="box">
							<h3>Mesma mensagem enviada a<span>{n(detail.same.length, 'pessoa', 'pessoas')} em 24 horas</span></h3>
							{#each detail.same as s (s.id)}<p class="flex justify-between gap-4 py-1"><b class="text-ink min-w-0 break-words">{s.name}</b><span class="text-ink-dim whitespace-nowrap">{when(s.at)}</span></p>{/each}
						</section>
					{/if}
				</div>

				<div class="grid gap-5">
					<section class="box">
						<h3>Quem denunciou</h3>
						{#each detail.reporters as r (r.id)}
							<div class="py-1.5">
								<p class="flex justify-between gap-4">
									{#if detail.reporters.length > 1}<button class={['min-w-0 text-left font-bold break-words underline', r.id === other?.id && 'text-magenta']} aria-pressed={r.id === other?.id} onclick={() => (withId = r.id)}>{r.name}</button>{:else}<b class="min-w-0 break-words">{r.name}</b>{/if}
									<span class="text-right">{REASONS[r.reason]}</span>
								</p>
								<p class="text-ink-dim text-xs">{pastOf(r)}</p>
							</div>
						{/each}
					</section>
					<section class="box">
						<h3>Sobre a conta</h3>
						<dl>
							{@render fact('Criada em', day(about.createdAt))}
							{@render fact('Entra com', about.platforms.map((p) => PLATFORMS[p] ?? p).join(', ') || 'nada conectado')}
							{@render fact('Último giro', about.drawnAt ? when(about.drawnAt) : 'nunca')}
							{@render fact('Coleção', n(about.cards, 'card', 'cards'))}
							{@render fact('Moedas', num(about.coins))}
							{@render fact('Mensagens em 7 dias', about.messages ? `${num(about.messages)} para ${n(about.people, 'pessoa', 'pessoas')}` : 'nenhuma')}
							{@render fact('Quem bloqueou', n(about.blockedBy, 'jogador', 'jogadores'))}
						</dl>
					</section>
					{#if detail.history.length}
						<section class="box">
							<h3>Histórico</h3>
							<dl>
								{#each detail.history as h (h.id)}
									<div class="flex justify-between gap-4 py-1">
										<dt class="text-ink-dim">{day(h.at)}</dt>
										<dd class="text-ink min-w-0 text-right break-words">{actionOf(h)}<br />{[...h.reasons.map((r) => REASONS[r]), `por ${h.by}`].join(', ')}</dd>
									</div>
								{/each}
							</dl>
						</section>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>

<Modal bind:open={muting} title="Silenciar {detail?.user.name}">
	<form onsubmit={(e) => { e.preventDefault(); void decide({ action: 'mute', days }, 'Pessoa silenciada.'); }}>
		<p class="text-ink-dim mb-3 text-sm">A pessoa continuará jogando, mas não poderá mandar mensagens.</p>
		<select class="field" aria-label="Por quanto tempo" bind:value={days}>
			{#each MUTE_DAYS as d (d)}<option value={d}>{n(d, 'dia', 'dias')}</option>{/each}
		</select>
		<div class="mt-4 flex justify-end gap-2">
			<button type="button" class="btn btn-ghost" onclick={() => (muting = false)}>Cancelar</button>
			<button class="btn" disabled={busy}>Silenciar</button>
		</div>
	</form>
</Modal>

<Modal bind:open={banning} title="Banir {detail?.user.name}">
	<form onsubmit={(e) => { e.preventDefault(); void decide({ action: 'ban', reason }, 'Pessoa banida.'); }}>
		<label class="text-ink-dim mb-1 block text-xs" for="ban-reason">Motivo, que a pessoa verá no site e na bot</label>
		<textarea id="ban-reason" class="field" rows="3" required maxlength={MAX_BAN_REASON} bind:value={reason}></textarea>
		<div class="mt-4 flex justify-end gap-2">
			<button type="button" class="btn btn-ghost" onclick={() => (banning = false)}>Cancelar</button>
			<button class="btn btn-danger" disabled={busy || !reason.trim()}>Banir</button>
		</div>
	</form>
</Modal>

<style>
	.box {
		min-width: 0;
		padding: 1.1rem 1.25rem;
		border: 1px solid var(--color-line);
		border-radius: 1rem;
		background: var(--color-panel);
	}
	h3 {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.6rem;
		font-weight: 700;
	}
	h3 span {
		flex: none;
		color: var(--color-ink-dim);
		font-weight: 400;
		font-size: 0.75rem;
	}
</style>
