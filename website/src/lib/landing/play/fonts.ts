import type { PageFont } from '@girae/database/pageStyle';
import './fonts.css';

// `wide` is how much of the size a usual letter takes. the files and their licenses are in fonts/
const font = (name: string, wide: number, style = '400') => ({ css: `${style} 1em '${name}', 'Girae Text', Arial, sans-serif`, wide });
export const FONTS: Record<PageFont, ReturnType<typeof font>> = {
	girae: font('Girae Title', 0.72, 'italic 900'),
	gordinha: font('Girae Gordinha', 0.6),
	revista: font('Girae Revista', 0.42, 'italic 400'),
	gotica: font('Girae Gotica', 0.42),
	placa: font('Girae Placa', 0.44),
	pixel: font('Girae Pixel', 0.6, '700'),
	cartaz: font('Girae Cartaz', 0.45),
	caneta: font('Girae Caneta', 0.48),
};

// the size that fits a name in one line of `room`. very long ones stop getting smaller and take more lines
export function nameSize(name: string, font: PageFont, biggest: number, room: number): number {
	const width = [...name].reduce((sum, letter) => sum + (letter <= 'ɏ' ? FONTS[font].wide * (/[A-ZÀ-ÝMWmw]/.test(letter) ? 1.3 : 1) : 1.1), 0);
	return Math.round(Math.min(biggest, Math.max(biggest / 4, room / width)) * 100) / 100;
}
