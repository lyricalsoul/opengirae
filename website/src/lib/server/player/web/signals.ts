import { createHmac } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { Signals } from '@girae/database/webAccounts';

// the key makes them useless outside of here: an IP alone could be found again by hashing all of them.
// the prefix keeps it apart from everything else signed with the same secret
export function keyed(what: string, value: string): string {
	if (!env.BETTER_AUTH_SECRET) throw new Error('BETTER_AUTH_SECRET is not set');
	return createHmac('sha256', env.BETTER_AUTH_SECRET).update(`web-account:${what}:${value}`).digest('hex');
}

// a home has a whole /64, and a phone changes inside it every day
export function networkOf(address: string): string {
	const ip = address.trim().toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '').replace(/%.*$/, '');
	if (!isIPv6(ip)) return ip;
	const [head = '', tail] = ip.split('::') as [string, string | undefined];
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
	return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

// only what tells one kind of browser from another. nothing is drawn or played to find out
export const BROWSER_TRAITS = ['zone', 'languages', 'screen', 'cores', 'memory', 'touch', 'platform'] as const;
export type BrowserTraits = Record<(typeof BROWSER_TRAITS)[number], string>;

export function readTraits(value: unknown): BrowserTraits | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const given = value as Record<string, unknown>;
	const traits = BROWSER_TRAITS.map((name) => [name, given[name]] as const);
	if (!traits.every(([, v]) => typeof v === 'string' && v.length <= 120)) return undefined;
	return Object.fromEntries(traits) as BrowserTraits;
}

// without the versions: they change with every update, and the person doesn't
const steady = (agent: string) => agent.replace(/[\d._]+/g, '#').slice(0, 400);

export function signalsOf(event: Pick<RequestEvent, 'request' | 'getClientAddress'>, device: string, traits: BrowserTraits): Signals {
	const { headers } = event.request;
	const looks = [steady(headers.get('user-agent') ?? ''), headers.get('accept-language')?.slice(0, 200) ?? '', ...BROWSER_TRAITS.map((name) => traits[name])];
	return {
		device: keyed('device', device),
		browser: keyed('browser', JSON.stringify(looks)),
		network: keyed('network', networkOf(event.getClientAddress())),
	};
}

// for staff to read, so only names from these lists and never the header itself
const BROWSERS: [RegExp, string][] = [[/Edg(e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Mac OS X|Macintosh/, 'Mac'], [/Linux/, 'Linux']];
export function describeDevice(agent: string | null): string {
	const of = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(agent ?? ''))?.[1];
	return [of(BROWSERS), of(SYSTEMS)].filter(Boolean).join(', ') || 'Desconhecido';
}
