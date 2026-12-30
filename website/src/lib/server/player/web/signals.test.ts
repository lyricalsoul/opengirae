import { describe, expect, mock, test } from "bun:test";

const env: Record<string, string | undefined> = { BETTER_AUTH_SECRET: "test-secret-not-a-real-one" };
mock.module("$env/dynamic/private", () => ({ env }));
const { BROWSER_TRAITS, describeDevice, keyed, networkOf, readTraits, signalsOf } = await import("./signals");

const TRAITS = Object.fromEntries(BROWSER_TRAITS.map((name) => [name, name])) as any;
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const from = (ip: string, agent = CHROME) => ({ request: new Request("https://girae.io", { headers: { "user-agent": agent, "accept-language": "pt-BR" } }), getClientAddress: () => ip }) as any;

describe("networkOf", () => {
	test.each([
		["200.1.2.3", "200.1.2.3"], ["::ffff:200.1.2.3", "200.1.2.3"],
		["2804:14d:1:2:aaaa:bbbb:cccc:dddd", "2804:14d:1:2::/64"], ["2804:014d:0001:0002::1", "2804:14d:1:2::/64"], ["2804:14D:1:2::9", "2804:14d:1:2::/64"],
		["2804::1", "2804:0:0:0::/64"], ["::1", "0:0:0:0::/64"], ["fe80::1%eth0", "fe80:0:0:0::/64"],
	])("%p is %p", (ip, network) => expect(networkOf(ip)).toBe(network));

	test("a phone that changes inside its /64 is the same, and the next house isn't", () => {
		expect(networkOf("2804:14d:1:2::a")).toBe(networkOf("2804:14d:1:2:ffff::b"));
		expect(networkOf("2804:14d:1:2::a")).not.toBe(networkOf("2804:14d:1:3::a"));
	});
});

describe("signals", () => {
	test("are hashes, and nothing of the person is in them", () => {
		for (const value of Object.values(signalsOf(from("200.1.2.3"), "device", TRAITS))) expect(value).toMatch(/^[0-9a-f]{64}$/);
	});

	test("depend on the secret and on what they are about", () => {
		const before = keyed("network", "200.1.2.3");
		expect(keyed("device", "200.1.2.3")).not.toBe(before);
		env.BETTER_AUTH_SECRET = "another";
		expect(keyed("network", "200.1.2.3")).not.toBe(before);
		env.BETTER_AUTH_SECRET = undefined;
		expect(() => keyed("network", "200.1.2.3")).toThrow();
		env.BETTER_AUTH_SECRET = "test-secret-not-a-real-one";
	});

	test("survive a browser update, and tell browsers apart", () => {
		const one = signalsOf(from("1.1.1.1"), "d", TRAITS).browser;
		expect(signalsOf(from("2.2.2.2", CHROME.replace("140", "141")), "e", TRAITS).browser).toBe(one);
		expect(signalsOf(from("1.1.1.1"), "d", { ...TRAITS, zone: "other" }).browser).not.toBe(one);
		expect(signalsOf(from("1.1.1.1", "Firefox"), "d", TRAITS).browser).not.toBe(one);
	});

	test("moving text from one trait to the next isn't the same browser", () => {
		expect(signalsOf(from("1.1.1.1"), "d", { ...TRAITS, zone: "ab", languages: "c" }).browser).not.toBe(signalsOf(from("1.1.1.1"), "d", { ...TRAITS, zone: "a", languages: "bc" }).browser);
	});
});

describe("readTraits", () => {
	test("takes only what it asks for", () => expect(readTraits({ ...TRAITS, extra: "x" })).toEqual(TRAITS));
	test("refuses anything else", () => {
		for (const value of [null, undefined, "x", 5, [], {}, { ...TRAITS, zone: 5 }, { ...TRAITS, zone: "x".repeat(121) }, { ...TRAITS, zone: undefined }]) expect(readTraits(value)).toBeUndefined();
	});
});

describe("describeDevice", () => {
	test.each([
		[CHROME, "Chrome, Windows"], ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile/15E148 Safari/604.1", "Safari, iPhone"],
		[`${CHROME} Edg/140`, "Edge, Windows"], ["Mozilla/5.0 (Android 15; Mobile; rv:140.0) Firefox/140.0", "Firefox, Android"], [null, "Desconhecido"], ["<script>alert(1)</script>", "Desconhecido"],
	])("%p", (agent, text) => expect(describeDevice(agent)).toBe(text));
});
