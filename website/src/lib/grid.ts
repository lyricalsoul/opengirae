import { ModuleRegistry, AllCommunityModule, themeQuartz, colorSchemeDark } from 'ag-grid-community';

ModuleRegistry.registerModules([AllCommunityModule]);

export const gridTheme = themeQuartz.withPart(colorSchemeDark).withParams({
	accentColor: 'var(--color-magenta)',
	backgroundColor: 'var(--color-panel)',
	foregroundColor: 'var(--color-ink)',
	borderColor: 'var(--color-line)',
	fontFamily: 'inherit',
	wrapperBorderRadius: 16
});
