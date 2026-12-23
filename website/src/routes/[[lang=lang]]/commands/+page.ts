import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params }) => ({
	commands: params.lang === 'en' ? await import('@girae/i18n/en/commands/index') : await import('@girae/i18n/pt/commands/index')
});
