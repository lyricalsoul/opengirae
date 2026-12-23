import { expect, test } from "bun:test";
import { Glob } from "bun";
import { parse } from "svelte/compiler";

const root = `${import.meta.dir}/../..`;
const files = ["lib/components/app/*.svelte", "routes/app/*.svelte"].flatMap((pattern) => [...new Glob(pattern).scanSync(root)]);
const LABELS = ["title", "label", "placeholder", "aria-label", "alt", "header", "subtitle", "message"];
const isText = (value: string) => value !== "#rrggbb" && /\p{L}{2}/u.test(value);

function written(node: any, parent?: any): string[] {
	if (!node || typeof node !== "object") return [];
	if (Array.isArray(node)) return node.flatMap((child) => written(child, parent));
	if (node.type === "Comment") return [];
	if (node.type === "Attribute" && !LABELS.includes(node.name)) return [];
	if (node.type === "Text") return isText(node.data) ? [node.data.trim()] : [];
	if (node.type === "ExpressionTag") return [];
	return Object.values(node).flatMap((child) => written(child, node));
}

test("finds the components", () => expect(files.length).toBeGreaterThan(20));

test.each(files)("%s has no text of its own", async (file) => {
	const source = await Bun.file(`${root}/${file}`).text();
	const code = source.replace(/<!--[^]*?-->|(?<!:)\/\/.*/g, "");
	expect(written(parse(source, { modern: true }).fragment)).toEqual([]);
	expect(code.match(/(['"`])[^'"`\n]*[à-ÿ][^'"`\n]*\1/gi) ?? []).toEqual([]);
});
