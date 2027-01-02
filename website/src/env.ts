import { defineEnvVars } from '@sveltejs/kit/env';

// every variable the website reads has to be here, or it's undefined. none is required to start: the image is built without them, and what each one turns on checks for it
const optional = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
	ADDRESS_HEADER: optional,
	BETTER_AUTH_SECRET: optional,
	BYPASS_TELEGRAM_AUTH_DO_NOT_USE_THIS_IN_PROD_PRETTY_PLEASE: optional,
	DATABASE_URL: optional,
	DISCORD_ACTIVITY: optional,
	DISCORD_ACTIVITY_HOSTS: optional,
	DISCORD_CLIENT_ID: optional,
	DISCORD_CLIENT_SECRET: optional,
	LIVE_URL: optional,
	OIDC_CLIENT_ID: optional,
	OIDC_CLIENT_SECRET: optional,
	OIDC_DISCOVERY_URL: optional,
	ORIGIN: optional,
	TELEGRAM_OIDC_CLIENT_ID: optional,
	TELEGRAM_OIDC_CLIENT_SECRET: optional,
	TELEGRAM_TOKEN: optional,
	// where the server's errors go. its key is private
	TOMBO_SERVER_URL: optional,
	// where the pages' errors go, so it's in the browser too. its key can't read anything, and only works from our site
	TOMBO_URL: { ...optional, public: true },
});
