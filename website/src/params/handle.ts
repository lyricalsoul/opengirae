import type { ParamMatcher } from '@sveltejs/kit';

// girae.io/@name. in any case, because people type it by hand
export const match: ParamMatcher = (param) => /^@[a-z0-9_]{3,20}$/i.test(param);
