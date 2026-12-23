import type { Locale } from '@girae/i18n';

// drawn by scripts/previews.ts
export const PREVIEWS = ['home', 'guide', 'commands'] as const;
export type Preview = (typeof PREVIEWS)[number];

export const previewImage = (name: Preview, locale: Locale) => `/previews/${name}-${locale}.jpg`;
