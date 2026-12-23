import boxes from './lettering/boxes.json';
import { slug } from './slug';

const files = import.meta.glob<string>('./lettering/*.svg', { eager: true, query: '?url&no-inline', import: 'default' });

export function lettering(text: string) {
	const name = slug(text);
	const src = files[`./lettering/${name}.svg`];
	const viewBox = (boxes as Record<string, string>)[name];
	if (!src || !viewBox) throw new Error(`"${text}" has no drawing, add it to website/scripts/lettering.py`);
	const [, , width, height] = viewBox.split(' ').map(Number);
	return { src, viewBox, width, height };
}
