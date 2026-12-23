import { mount, unmount } from 'svelte';
import type { ICellRendererParams } from 'ag-grid-community';
import ActionsMenu, { type Action } from './components/ActionsMenu.svelte';

// the ⋮ column of an admin grid: a cell renderer that mounts the menu with the row's actions
export function actionsCell<Row>(actionsOf: (row: Row) => Action[]) {
	return class {
		eGui = document.createElement('div');
		instance?: object;

		init(params: ICellRendererParams<Row>) {
			this.eGui.className = 'flex h-full items-center';
			if (params.data) this.instance = mount(ActionsMenu, { target: this.eGui, props: { actions: actionsOf(params.data) } });
		}

		getGui() {
			return this.eGui;
		}

		destroy() {
			if (this.instance) unmount(this.instance);
		}
	};
}
