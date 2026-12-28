// discord only lets an activity load what goes through its URL mappings, so addresses from outside become paths of the app.
// every pair here needs the same mapping in the developer portal, see docs/agent/01-setup.md. no imports: lib/css.ts uses it

export type HostMapping = readonly [host: string, prefix: string];

// a * is one label, and takes its place in the prefix
export const DEFAULT_HOSTS: readonly HostMapping[] = [
	['girae.io', ''],
	['cdn.girae.io', '/cdn'],
	['girae-imgs.lyricalsoul.io', '/imgs'],
	['cdn.discordapp.com', '/avatars-discord'],
	['itunes.apple.com', '/itunes'],
	['audio-ssl.itunes.apple.com', '/clips'],
	['*.mzstatic.com', '/apple/*'],
];

let hosts: readonly HostMapping[] | undefined;

// only inside an activity. `extra` is what a deployment adds, like the image generator's host
export function mapAssets(extra: readonly HostMapping[]) {
	hosts = [...extra, ...DEFAULT_HOSTS];
}

export function assetUrl(url: string): string {
	if (!hosts || !/^https?:\/\//i.test(url)) return url;
	const { hostname, pathname, search } = new URL(url);
	for (const [host, prefix] of hosts) {
		if (host === hostname) return `${prefix}${pathname}${search}`;
		const label = host.startsWith('*') && hostname.endsWith(host.slice(1)) ? hostname.slice(0, 1 - host.length) : '';
		if (label && !label.includes('.')) return `${prefix.replace('*', label)}${pathname}${search}`;
	}
	return url;
}
