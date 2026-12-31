import { defineParams } from '@sveltejs/kit/params';
import { isMarketTab, isStoreSection, parseKey } from '#lib/landing/play/keys.ts';

const only = (matches: (param: string) => boolean) => (param: string) => (matches(param) ? param : undefined);

export const params = defineParams({
	// girae.io/@name. in any case, because people type it by hand
	handle: only((param) => /^@[a-z0-9_]{3,20}$/i.test(param)),
	id: only((param) => /^[1-9]\d{0,8}$/.test(param)),
	lang: only((param) => param === 'en'),
	market: only(isMarketTab),
	shelf: only((param) => !!parseKey(param)),
	store: only(isStoreSection)
});
