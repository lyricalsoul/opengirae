import { expect, test } from "bun:test";
import { marked } from "marked";
import { playerHtml, playerMarkdown } from "@girae/common/utilities/markdown";

const sent = (text: string) => marked.parseInline(playerMarkdown(text), { gfm: true }) as string;

test("bold, italic, strikethrough and code work, one inside the other too", () => {
  expect(sent('os **meus** e _os seus_ e ~~nada~~ `x`')).toBe('os <strong>meus</strong> e <em>os seus</em> e <del>nada</del> <code>x</code>');
  expect(sent('**a _b_ c**')).toBe('<strong>a <em>b</em> c</strong>');
  expect(sent('***x***')).toBe('<em><strong>x</strong></em>');
});

test("html, links and pictures stay as they were typed", () => {
  expect(sent('<b>oi</b> & <img src=x>')).toBe('&lt;b&gt;oi&lt;/b&gt; &amp; &lt;img src=x&gt;');
  expect(sent('[clique](https://x.y) ![a](b.png)')).not.toMatch(/<a [^>]*>clique|<img/);
  expect(sent('**[a](javascript:b)**')).toBe('<strong>[a](javascript:b)</strong>');
});

test("a marker left open can't reach the rest of the message", () => {
  for (const open of ['oi `', '**oi', 'oi _', '*', '``` a `', '~~x']) {
    const html = marked.parseInline(`${playerMarkdown(open)}\n\n\`12\` **Astarion** — _Baldur_ ~~y~~`) as string;
    expect(html).toEndWith('<code>12</code> <strong>Astarion</strong> — <em>Baldur</em> <del>y</del>');
  }
});

test("the app shows the same thing as html it can trust", () => {
  expect(playerHtml('**a _b_** <script> `<i>` ~~c~~ "d"')).toBe('<b>a <i>b</i></b> &lt;script&gt; <code>&lt;i&gt;</code> <s>c</s> "d"');
});
