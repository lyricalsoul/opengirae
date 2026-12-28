import { test, expect, describe, mock } from "bun:test";

// Separate file from playerAuth.test.ts because $env/dynamic/private is mocked once at
// module-import time - this file needs the bypass flag set, the other needs it unset.
mock.module("$env/dynamic/private", () => ({
	env: {
		TELEGRAM_TOKEN: "test-token-not-a-real-secret",
		BYPASS_TELEGRAM_AUTH_DO_NOT_USE_THIS_IN_PROD_PRETTY_PLEASE: "1",
		ORIGIN: "http://localhost:5173",
	},
}));

const { resolvePlayer } = await import("../../server/player/resolve");

// only who it resolves to: making that account here would mean deleting a developer's own in the cleanup
describe("resolvePlayer with the dev bypass flag set", () => {
	const devUser = { platform: "telegram", platformId: "1889562226" };

	test("falls back to the fixed dev user when there's no initData", async () => {
		expect(await resolvePlayer({})).toMatchObject(devUser);
	});

	test("an invalid initData falls through to the bypass, not to whoever it names", async () => {
		const INVALID_INIT_DATA = "user=%7B%22id%22%3A123%7D&auth_date=1700000000&hash=0000000000000000000000000000000000000000000000000000000000000000";
		expect(await resolvePlayer({ tmaInitData: INVALID_INIT_DATA })).toMatchObject(devUser);
	});
});

describe("authBypassEnabled", () => {
	test("is on for the flag plus a localhost ORIGIN, off for the flag with a real deployment's ORIGIN", async () => {
		const { env } = await import("$env/dynamic/private");
		const { authBypassEnabled } = await import("./authBypass");
		expect(authBypassEnabled()).toBe(true);

		const original = env.ORIGIN;
		try {
			(env as Record<string, string>).ORIGIN = "https://girae.io";
			expect(authBypassEnabled()).toBe(false);
			expect(await resolvePlayer({})).toEqual({ state: "signed_out" });
		} finally {
			(env as Record<string, string>).ORIGIN = original!;
		}
	});
});
