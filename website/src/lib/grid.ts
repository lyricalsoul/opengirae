import { ModuleRegistry, AllCommunityModule, provideGlobalGridOptions, themeQuartz, colorSchemeDark } from 'ag-grid-community';

ModuleRegistry.registerModules([AllCommunityModule]);

provideGlobalGridOptions({
	localeText: { noRowsToShow: 'Nada aqui ainda', loadingOoo: 'Carregando…', pageSizeSelectorLabel: 'Por página:', page: 'Página', of: 'de', to: 'a' }
});

export const gridTheme = themeQuartz.withPart(colorSchemeDark).withParams({
	accentColor: 'var(--color-magenta)',
	backgroundColor: 'var(--color-panel)',
	foregroundColor: 'var(--color-ink)',
	borderColor: 'var(--color-line)',
	fontFamily: 'inherit',
	wrapperBorderRadius: 16
});
