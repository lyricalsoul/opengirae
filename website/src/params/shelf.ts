import type { ParamMatcher } from '@sveltejs/kit';
import { parseKey } from '$lib/landing/play/keys';

export const match: ParamMatcher = (param) => !!parseKey(param);
