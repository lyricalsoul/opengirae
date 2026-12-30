import { env } from '#lib/server/env.ts';
import { authBypassEnabled } from '#lib/trpc/middleware/authBypass.ts';
import { configuredProviders } from '#lib/server/player/providers/index.ts';
import { activityHosts } from '#lib/server/activity.ts';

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
