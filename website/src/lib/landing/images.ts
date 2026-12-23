const files = import.meta.glob<string>('./cards/*.webp', { eager: true, query: '?url', import: 'default' });

export const cardImage = (id: number | string) => files[`./cards/${id}.webp`]!;
