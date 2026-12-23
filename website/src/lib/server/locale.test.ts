import { test, expect, describe } from 'bun:test';
import { handleLocale, pickLocale } from './locale';

describe('pickLocale', () => {
	test('follows the order the browser asks for', () => {
		expect(pickLocale('pt-BR,pt;q=0.9,en;q=0.8')).toBe('pt');
		expect(pickLocale('en-US,pt;q=0.5')).toBe('en');
		expect(pickLocale('pt;q=0.5,en;q=0.9')).toBe('en');
	});
	test('a language we do not have gets the next one we have, then english', () => {
		expect(pickLocale('es-AR,pt;q=0.5')).toBe('pt');
		expect(pickLocale('es-AR')).toBe('en');
	});
	test('nothing usable stays in portuguese', () => {
		for (const header of [null, '', '*', ';;q=', 'en;q=0']) expect(pickLocale(header)).toBe('pt');
	});
});

describe('handleLocale', () => {
	async function visit(path: string, { accept, cookie, route = '/[[lang=lang]]/commands' }: { accept?: string; cookie?: string; route?: string | null } = {}) {
		const url = new URL(path, 'https://girae.io');
		const set: Record<string, string> = {};
		const event = {
			url, route: { id: route }, params: url.pathname.startsWith('/en') ? { lang: 'en' } : {},
			request: new Request(url, { headers: accept ? { 'accept-language': accept } : {} }),
			cookies: { get: () => cookie, set: (name: string, value: string) => void (set[name] = value) }
		} as any;
		const resolve = async (_: unknown, { transformPageChunk }: any) => new Response(transformPageChunk({ html: '<html lang="%lang%">' }));
		try {
			const response = await handleLocale({ event, resolve } as any);
			return { status: response.status, to: response.headers.get('location'), vary: response.headers.get('vary'), body: await response.text(), set };
		} catch (e: any) {
			return { status: e.status, to: e.location, set };
		}
	}

	test('an english browser goes to /en, keeping the page and the search', async () => {
		expect(await visit('/commands?a=1', { accept: 'en-US' })).toMatchObject({ status: 302, to: '/en/commands?a=1', vary: 'Accept-Language, Cookie' });
	});
	test('a portuguese browser stays, and the answer still says it depends on the language', async () => {
		expect(await visit('/commands', { accept: 'pt-BR' })).toMatchObject({ status: 200, vary: 'Accept-Language, Cookie', body: '<html lang="pt-BR">' });
	});
	test('the choice in the cookie wins over the browser', async () => {
		expect((await visit('/commands', { accept: 'en-US', cookie: 'pt' })).status).toBe(200);
		expect((await visit('/commands', { accept: 'pt-BR', cookie: 'en' })).to).toBe('/en/commands');
	});
	test('an /en address is never redirected', async () => {
		expect(await visit('/en/commands', { accept: 'pt-BR', cookie: 'pt' })).toMatchObject({ status: 200, body: '<html lang="en">' });
	});
	test('the switch saves the choice and cleans the address', async () => {
		expect(await visit('/en/commands?lang=pt', { accept: 'en-US' })).toMatchObject({ status: 303, to: '/commands', set: { lang: 'pt' } });
		expect(await visit('/?lang=en', { route: '/[[lang=lang]]' })).toMatchObject({ status: 303, to: '/en', set: { lang: 'en' } });
		expect((await visit('/commands?lang=xx', { accept: 'pt' })).set).toEqual({});
	});
	test('the mini app, the admin, the api and unknown addresses are left alone', async () => {
		for (const route of ['/app', '/admin/cards', '/api/health', null]) {
			expect(await visit('/app', { accept: 'en-US', route })).toMatchObject({ status: 200, to: null, body: '<html lang="pt-BR">' });
		}
	});
});
