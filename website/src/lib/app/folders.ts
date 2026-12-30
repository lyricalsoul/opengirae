import type { inferRouterOutputs } from '@trpc/server';
import type { Router } from '#lib/trpc/router.ts';
import type { Kind } from '#lib/app/shelf.svelte.ts';
import { fill, pick, t } from '#lib/app/texts.ts';

export type Folders = inferRouterOutputs<Router>['telegram']['folders'];
export type OpenFolder = Folders['get'];
export type Colors = NonNullable<OpenFolder['colors']>;

export const countOf = (kind: Kind, count: number) => fill(pick(kind === 'cards' ? t.folders.cards : t.folders.items, count), { count });
export const refusal = (reason: keyof typeof t.folders.refusals | 'unknown') => t.folders.refusals[reason === 'unknown' ? 'unknownItem' : reason];

export const PALETTES: { name: keyof typeof t.folders.palettes; colors: Colors | null }[] = [
	{ name: 'original', colors: null },
	{ name: 'blue', colors: { dark: '#0b2545', light: '#f5ead0' } },
	{ name: 'pink', colors: { dark: '#1e1b4b', light: '#f472b6' } },
	{ name: 'lime', colors: { dark: '#052e16', light: '#d9f99d' } },
	{ name: 'orange', colors: { dark: '#3b0a1e', light: '#fdba74' } },
	{ name: 'gray', colors: { dark: '#0a0a0a', light: '#fafafa' } },
];
