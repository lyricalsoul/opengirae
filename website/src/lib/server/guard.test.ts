import { expect, test } from "bun:test";
import { initTRPC, TRPCError } from "@trpc/server";
import { handleGuard, limiter, MAX_BATCH } from "./guard";
import { hideUnexpected } from "../trpc/t";

const get = (path: string) => handleGuard({ event: { url: new URL(path, "https://girae.io") }, resolve: async () => new Response("ok") } as never) as Promise<Response>;

test("only the mini app can be opened inside another site", async () => {
	for (const path of ["/", "/admin/users", "/beta/girar", "/apple", "/@app"]) expect((await get(path)).headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
	for (const path of ["/app", "/app/"]) expect((await get(path)).headers.get("content-security-policy")).toBeNull();
	expect((await get("/app")).headers.get("x-content-type-options")).toBe("nosniff");
});

test("one request can't ask for hundreds of things, however the commas are written", async () => {
	const many = (n: number, comma = ",") => `/trpc/${Array(n).fill("a.b").join(comma)}?batch=1`;
	expect((await get(many(MAX_BATCH))).status).toBe(200);
	expect((await get(many(MAX_BATCH + 1))).status).toBe(413);
	expect((await get(many(MAX_BATCH + 1, "%2C"))).status).toBe(413);
});

test("each player has their own limit, and it starts over", () => {
	const ok = limiter(2, 1000);
	expect([ok(1, 5000), ok(1, 5001), ok(1, 5002), ok(2, 5003)]).toEqual([true, true, false, true]);
	expect(ok(1, 6000)).toBe(true);
});

test("an error nobody expected says nothing about itself, and ours still do", async () => {
	const t = initTRPC.create({ errorFormatter: hideUnexpected });
	const router = t.router({ boom: t.procedure.query(() => { throw new Error('Failed query: select "secret" from users'); }), ours: t.procedure.query(() => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "no_answer" }); }) });
	const said = async (path: "boom" | "ours") => {
		const error = await router.createCaller({})[path]().then(() => undefined, (e: TRPCError) => e);
		return router.getErrorShape({ error: error!, type: "query", path, input: undefined, ctx: undefined }).message;
	};
	expect(await said("boom")).toBe("internal");
	expect(await said("ours")).toBe("no_answer");
});
