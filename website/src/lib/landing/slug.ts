// the file name of a drawn text. website/scripts/lettering.py has the same rule
export const slug = (text: string) =>
	text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
