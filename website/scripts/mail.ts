// Draws the images of the emails into static/mail/, because inboxes don't show svg. Run it from website/ with `bun scripts/mail.ts`
// after changing a title in packages/i18n/texts/replies/webAccount.pkl. Needs Google Chrome (or CHROME=<path>).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { MAIL_TITLES } from '@girae/common/webAccountMail';
import { repliesIn } from '@girae/common/replies';
import { LOCALES } from '@girae/i18n';
import boxes from '../src/lib/landing/lettering/boxes.json';
import { slug } from '../src/lib/landing/slug';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const landing = `${process.cwd()}/src/lib/landing`;
const work = mkdtempSync(`${tmpdir()}/mail-`);

// twice the size it's shown at, for sharp screens
async function draw(svg: string, width: number, height: number, out: string) {
	await Bun.write(`${work}/page.html`, `<!doctype html><style>*{margin:0}img{display:block;width:${width}px;height:${height}px}</style><img src="file://${svg}">`);
	await Bun.$`${CHROME} --headless=new --user-data-dir=${work}/chrome --allow-file-access-from-files --hide-scrollbars --default-background-color=00000000 --force-device-scale-factor=2 --window-size=${width},${height} --screenshot=${process.cwd()}/static/mail/${out}.png ${`file://${work}/page.html`}`.quiet();
}

for (const locale of LOCALES) {
	for (const [name, widths] of Object.entries(MAIL_TITLES)) {
		const drawing = slug(repliesIn(locale).t.webAccount[name as keyof typeof MAIL_TITLES].title);
		const [, , w, h] = (boxes as Record<string, string>)[drawing]!.split(' ').map(Number);
		await draw(`${landing}/lettering/${drawing}.svg`, widths[locale], Math.round((widths[locale] * h!) / w!), `${name}-${locale}`);
	}
}
await draw(`${landing}/art/mark.svg`, 64, 31, 'mark');
rmSync(work, { recursive: true, force: true });
process.exit(0);
