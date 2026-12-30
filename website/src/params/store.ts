import type { ParamMatcher } from '@sveltejs/kit';
import { isStoreSection } from '$lib/landing/play/keys';

export const match: ParamMatcher = (param) => isStoreSection(param);
