<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { MAX_BAN_REASON } from '@girae/database/reportRules';
	import Modal from '#lib/components/Modal.svelte';
	import DonationHistoryModal from '#lib/components/DonationHistoryModal.svelte';
	import {
		createGrid,
		type GridApi,
		type GridOptions,
		type ICellRendererParams,
		type IDatasource
	} from 'ag-grid-community';
	import { gridTheme } from '#lib/grid.ts';
	import { debounced } from '#lib/debounced.svelte.ts';
	import { trpc } from '#lib/trpc/client.ts';
	import { toast } from '#lib/stores/toast.svelte.ts';
	import { actionsCell } from '#lib/actionsCell.ts';

	type UserRow = {
		id: number;
		displayName: string;
		avatarUrl: string;
		ownPhoto: boolean;
		coins: number;
		usedDraws: number;
		maxDraws: number;
		isBanned: boolean;
		isAdmin: boolean;
	};

	let gridDiv: HTMLDivElement;
	let gridApi: GridApi<UserRow> | undefined;
	let query = $state(page.url.searchParams.get('q') ?? '');
	const search = debounced(() => query);

	$effect(() => {
		search.current;
		gridApi?.purgeInfiniteCache();
	});

	let banDialogOpen = $state(false);
	let banTargetId = $state<number | null>(null);
	let banReason = $state('');

	let historyDialogOpen = $state(false);
	let historyUserId = $state<number | null>(null);
	let historyUserName = $state('');

	function openHistory(userId: number, displayName: string) {
		historyUserId = userId;
		historyUserName = displayName;
		historyDialogOpen = true;
	}

	function openBanDialog(userId: number) {
		banTargetId = userId;
		banReason = '';
		banDialogOpen = true;
	}

	// without a reason the ban is lifted
	async function applyBanned(userId: number, banMessage?: string) {
		const isBanned = banMessage !== undefined;
		const rowNode = gridApi?.getRowNode(String(userId));
		const prev = rowNode?.data;
		if (rowNode?.data) rowNode.setData({ ...rowNode.data, isBanned });
		try {
			await trpc().users.setBanned.mutate(banMessage === undefined ? { userId, isBanned: false } : { userId, isBanned: true, banMessage });
			toast.success(isBanned ? 'Usuário banido' : 'Usuário desbanido');
		} catch {
			if (prev) rowNode?.setData(prev);
			toast.error('Não foi possível atualizar o usuário');
		}
	}

	async function confirmBan(e: SubmitEvent) {
		e.preventDefault();
		if (banTargetId === null) return;
		banDialogOpen = false;
		await applyBanned(banTargetId, banReason);
	}

	async function unban(userId: number) {
		await applyBanned(userId);
	}

	async function toggleAdmin(userId: number, isAdmin: boolean) {
		const rowNode = gridApi?.getRowNode(String(userId));
		const prev = rowNode?.data;
		const next = !isAdmin;
		if (rowNode?.data) rowNode.setData({ ...rowNode.data, isAdmin: next });
		try {
			await trpc().users.setIsAdmin.mutate({ userId, isAdmin: next });
			toast.success(next ? 'Agora é admin' : 'Admin removido');
		} catch {
			if (prev) rowNode?.setData(prev);
			toast.error('Não foi possível atualizar o usuário');
		}
	}

	async function removePhoto(userId: number) {
		try {
			await trpc().users.removePhoto.mutate({ userId });
			const rowNode = gridApi?.getRowNode(String(userId));
			if (rowNode?.data) rowNode.setData({ ...rowNode.data, avatarUrl: '', ownPhoto: false });
			toast.success('Foto removida');
		} catch {
			toast.error('Não foi possível remover a foto');
		}
	}

	function userCellRenderer(params: ICellRendererParams<UserRow>) {
		const wrap = document.createElement('div');
		wrap.className = 'flex h-full items-center gap-2';
		if (!params.data) return wrap;

		const img = document.createElement('img');
		img.src = params.data.avatarUrl;
		img.width = 32;
		img.height = 32;
		img.className = 'rounded-full object-cover shrink-0';
		img.onerror = () => {
			const fallback = document.createElement('div');
			fallback.className =
				'bg-bg-soft text-ink-dim flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold';
			fallback.textContent = params.data!.displayName.slice(0, 2).toUpperCase();
			img.replaceWith(fallback);
		};

		const name = document.createElement('span');
		name.textContent = params.data.displayName;

		wrap.append(img, name);
		return wrap;
	}

	function badgeCellRenderer(params: ICellRendererParams<UserRow, boolean>) {
		const span = document.createElement('span');
		span.textContent = params.value ? 'Sim' : 'Não';
		span.className = params.value ? 'text-magenta font-semibold' : 'text-ink-dim';
		return span;
	}

	const ActionsCell = actionsCell<UserRow>((row) => [
		{ label: 'Ver histórico de doações', onSelect: () => openHistory(row.id, row.displayName) },
		...(row.ownPhoto ? [{ label: 'Remover foto', onSelect: () => removePhoto(row.id), danger: true }] : []),
		row.isBanned
			? { label: 'Desbanir', onSelect: () => unban(row.id) }
			: { label: 'Banir', onSelect: () => openBanDialog(row.id), danger: true },
		{ label: row.isAdmin ? 'Remover admin' : 'Tornar admin', onSelect: () => toggleAdmin(row.id, row.isAdmin) }
	]);

	const pageSize = 20;
	const sortableFields = ['displayName', 'coins', 'usedDraws', 'isBanned', 'isAdmin'] as const;

	const datasource: IDatasource = {
		getRows: async (params) => {
			try {
				const sort = params.sortModel[0];
				const sortField = sortableFields.find((f) => f === sort?.colId);
				const result = await trpc().users.list.query({
					offset: params.startRow,
					limit: params.endRow - params.startRow,
					query: search.current || undefined,
					sortField,
					sortDir: sort?.sort ?? undefined
				});
				const lastRow = params.startRow + result.rows.length >= result.total ? result.total : undefined;
				params.successCallback(result.rows, lastRow);
			} catch {
				params.failCallback();
			}
		}
	};

	const gridOptions: GridOptions<UserRow> = {
		theme: gridTheme,
		rowModelType: 'infinite',
		datasource,
		cacheBlockSize: pageSize,
		suppressLoadingOverlay: true,
		getRowId: (params) => (params.data ? String(params.data.id) : crypto.randomUUID()),
		domLayout: 'autoHeight',
		pagination: true,
		paginationPageSize: pageSize,
		defaultColDef: { sortable: true, filter: false, resizable: true },
		columnDefs: [
			{ headerName: 'Usuário', field: 'displayName', cellRenderer: userCellRenderer, flex: 2, minWidth: 220 },
			{ headerName: 'Moedas', field: 'coins', width: 120 },
			{
				headerName: 'Giros',
				field: 'usedDraws',
				valueFormatter: (p) => `${p.data?.usedDraws}/${p.data?.maxDraws}`,
				width: 110
			},
			{ headerName: 'Banido', field: 'isBanned', cellRenderer: badgeCellRenderer, width: 110 },
			{ headerName: 'Admin', field: 'isAdmin', cellRenderer: badgeCellRenderer, width: 110 },
			{ headerName: '', cellRenderer: ActionsCell, sortable: false, width: 70 }
		]
	};

	onMount(() => {
		gridApi = createGrid(gridDiv, gridOptions);
	});

	onDestroy(() => {
		gridApi?.destroy();
	});
</script>

<div class="mb-4">
	<input type="search" bind:value={query} placeholder="Buscar por nome…" class="field max-w-sm" />
</div>

<div bind:this={gridDiv}></div>

<Modal bind:open={banDialogOpen} title="Banir usuário">
	<form onsubmit={confirmBan}>
		<label class="text-ink-dim mb-1 block text-xs" for="ban-reason">Motivo, que a pessoa verá no site e na bot</label>
		<textarea id="ban-reason" bind:value={banReason} required maxlength={MAX_BAN_REASON} rows="3" class="field"></textarea>
		<div class="mt-4 flex justify-end gap-2">
			<button type="button" class="btn btn-ghost" onclick={() => (banDialogOpen = false)}>Cancelar</button>
			<button type="submit" class="btn btn-danger" disabled={!banReason.trim()}>Banir</button>
		</div>
	</form>
</Modal>

<DonationHistoryModal bind:open={historyDialogOpen} userId={historyUserId} userName={historyUserName} />
