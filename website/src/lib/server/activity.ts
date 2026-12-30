import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import type { HostMapping } from '../app/assets';

// discord opens an activity at the root of what its mapping points to, and the app is at /app.
// relative, and before the language redirect: both would lose discord's params or its proxy
export const handleActivityEntry: Handle = ({ event, resolve }) => {
	const { pathname, searchParams, search } = event.url;
	if (pathname === '/' && searchParams.has('frame_id') && searchParams.has('instance_id')) redirect(302, `/app${search}`);
	return resolve(event);
};

// DISCORD_ACTIVITY_HOSTS: more mappings as host=/prefix, separated by commas
export const activityHosts = (value: string | undefined): HostMapping[] =>
	(value ?? '').split(',').flatMap((pair) => {
		const [host, prefix] = pair.trim().split('=');
		return host && prefix?.startsWith('/') && !prefix.startsWith('//') ? [[host, prefix]] : [];
	});
