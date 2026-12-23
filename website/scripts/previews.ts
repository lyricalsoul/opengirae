// Draws the images link previews show, into static/previews/. Run it from website/ with `bun scripts/previews.ts`
// after changing a heading or this layout. Needs Google Chrome (or CHROME=<path>) and ffmpeg.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { LOCALES } from '@girae/i18n';
import * as en from '@girae/i18n/en/site/index';
import * as pt from '@girae/i18n/pt/site/index';
import { slug } from '../src/lib/landing/slug';
import { PREVIEWS, previewImage, type Preview } from '../src/lib/preview';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const landing = `file://${process.cwd()}/src/lib/landing`;
const css = await Bun.file('src/lib/landing/landing.css').text();
const clips = [...css.matchAll(/^\.f([012]) \{[^}]*\}/gm)].map((m) => m[0]).join('\n');

const LOOKS: Record<Preview, { background: string; cards?: number[] }> = {
	home: { background: '#ffffff' },
	guide: { background: '#ffc530', cards: [14703, 13675, 14714] },
	commands: { background: '#33e6da', cards: [21079, 14773, 25445] }
};
const SPOTS = ['left:660px;top:150px;rotate:-10deg', 'left:905px;top:120px;rotate:9deg', 'left:775px;top:80px;rotate:-1deg'];

const card = (id: number, i: number) => `<div class="card f${id % 3}" style="${SPOTS[i]}">
	<img class="photo" src="${landing}/cards/${id}.webp"><img class="frame" src="${landing}/art/frame${id % 3}.svg"></div>`;

const html = (name: Preview, heading: string) => `<!doctype html><meta charset="utf-8"><style>
	* { margin: 0; box-sizing: border-box }
	body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: ${LOOKS[name].background} }
	.mark { position: absolute; left: 60px; top: 50px; width: 190px }
	.heading { position: absolute; left: 50px; top: 215px; width: 560px; height: 340px; object-fit: contain; object-position: left center }
	.card { position: absolute; width: 285px; aspect-ratio: 450/630 }
	.card img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover }
	.machine { position: absolute; left: 610px; top: 15px; width: 600px }
	.photo { clip-path: var(--clip) }
	${clips}
</style>
<img class="mark" src="${landing}/art/mark.svg"><img class="heading" src="${landing}/lettering/${slug(heading)}.svg">
${LOOKS[name].cards?.map(card).join('') ?? `<img class="machine" src="${landing}/art/hero.svg">`}`;

const work = mkdtempSync(`${tmpdir()}/previews-`);
for (const locale of LOCALES) {
	const texts = { pt, en }[locale];
	const headings: Record<Preview, string> = {
		home: texts.landing.hero.heading,
		guide: texts.guidePage.heading,
		commands: texts.commandsPage.heading
	};
	for (const name of PREVIEWS) {
		await Bun.write(`${work}/page.html`, html(name, headings[name]));
		await Bun.$`${CHROME} --headless=new --user-data-dir=${work}/chrome --allow-file-access-from-files --hide-scrollbars --window-size=1200,630 --screenshot=${work}/shot.png ${`file://${work}/page.html`}`.quiet();
		await Bun.$`ffmpeg -y -loglevel error -i ${work}/shot.png -vf crop=1200:630:0:0 -q:v 3 static${previewImage(name, locale)}`;
	}
}
rmSync(work, { recursive: true, force: true });
