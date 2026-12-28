import { test, expect, describe } from "bun:test";
import { assetUrl } from "./assets";
import { screenFromLink, screenQuery } from "./screens";
import { activityHosts, handleActivityEntry } from "../server/activity";

describe("assets inside discord", () => {
	// it changes a module's state, so it runs in a process of its own
	const mapped = (url: string) => {
		const code = `const { assetUrl, mapAssets } = await import(${JSON.stringify(`${import.meta.dir}/assets.ts`)}); mapAssets([["media.example.com", "/generated"]]); process.stdout.write(assetUrl(${JSON.stringify(url)}))`;
		return Bun.spawnSync([process.execPath, "-e", code]).stdout.toString();
	};

	test.each([
		["https://cdn.girae.io/cards/a.webp", "/cdn/cards/a.webp"],
		["https://girae-imgs.lyricalsoul.io/x.png?v=2", "/imgs/x.png?v=2"],
		["https://girae.io/designs/ficha.jpg", "/designs/ficha.jpg"],
		["https://is5-ssl.mzstatic.com/image/a.jpg", "/apple/is5-ssl/image/a.jpg"],
		["https://media.example.com/results/1.png", "/generated/results/1.png"],
		["https://cdn.girae.io.evil.example/a.png", "https://cdn.girae.io.evil.example/a.png"],
		["https://a.b.mzstatic.com/a.jpg", "https://a.b.mzstatic.com/a.jpg"],
		["/designs/ficha.jpg", "/designs/ficha.jpg"],
		["data:image/png;base64,AA", "data:image/png;base64,AA"],
	])("%s", (url, expected) => expect(mapped(url!)).toBe(expected!));

	test("outside discord nothing changes", () => expect(assetUrl("https://cdn.girae.io/a.webp")).toBe("https://cdn.girae.io/a.webp"));

	test("more hosts come from the environment", () => {
		expect(activityHosts("a.example=/a, b.example=/b")).toEqual([["a.example", "/a"], ["b.example", "/b"]]);
		expect(activityHosts("bad, c.example=//evil.example,d.example=https://x")).toEqual([]);
		expect(activityHosts(undefined)).toEqual([]);
	});
});

describe("screens from a link", () => {
	test.each([
		["trocas", "id=trocas"], ["troca_12", "id=troca_12"], ["pastas", "id=pastas"], ["4821", "id=4821"],
		["loja", "tab=loja"], ["leilao", "tab=leilao"], ["colecoes", "tab=colecoes"], ["inventario", "tab=inventario"],
		["//evil.example", ""], ["troca_12x", ""], ["", ""],
	])("%s", (value, expected) => expect(screenFromLink(value).toString()).toBe(expected!));

	test("a query keeps only the screen", () => expect(screenQuery(new URLSearchParams("id=12&tab=leilao&login=done&next=x")).toString()).toBe("tab=leilao&id=12"));
});

describe("discord opening the root", () => {
	const visit = async (path: string) => {
		try {
			await handleActivityEntry({ event: { url: new URL(path, "https://girae.io") }, resolve: () => new Response("page") } as any);
			return "page";
		} catch (e: any) {
			return e.location;
		}
	};

	test("goes to the app with discord's params", async () => expect(await visit("/?frame_id=f&instance_id=i&custom_id=loja")).toBe("/app?frame_id=f&instance_id=i&custom_id=loja"));
	test.each(["/", "/?frame_id=f", "/guia?frame_id=f&instance_id=i"])("%s stays", async (path) => expect(await visit(path)).toBe("page"));
});
