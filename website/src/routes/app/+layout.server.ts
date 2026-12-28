import { env } from '$env/dynamic/private';
import { authBypassEnabled } from '$lib/trpc/middleware/authBypass';
import { configuredProviders } from '$lib/server/player/providers';
import { activityHosts } from '$lib/server/activity';

export function load() {
	return {
		authBypassed: authBypassEnabled(),
		login: {
			providers: configuredProviders(),
			// public, it is in every invite link
			discordClientId: env.DISCORD_CLIENT_ID ?? null,
			activityHosts: activityHosts(env.DISCORD_ACTIVITY_HOSTS),
		},
	};
}
