import type { HandleClientError } from '@sveltejs/kit/hooks';
import { TOMBO_URL } from '$app/env/public';
import { page } from '$app/state';
import { ids } from '#lib/errors/ids.ts';
import { reportTo } from '#lib/errors/report.ts';
import { visitor, watch } from '#lib/errors/tombo.js';
import { who } from '#lib/errors/who.ts';

const report = reportTo(TOMBO_URL);

// the route and not the address, which can have someone's @ in it
const about = () => ({ where: page.route.id ?? '', user: (page.data.me as number | undefined) ?? who.id, context: { 'opened in': who.openedIn, ...ids(page.params) } });

if (report) watch(report, about);

export const handleError: HandleClientError = ({ error, kind, event }) => {
	if (kind !== 'unknown') return;
	console.error(error);
	// the page it was going to, which isn't the one in `page` yet
	report?.(error, { kind: 'crash', ...about(), where: event.route.id ?? '', context: { ...visitor(), 'opened in': who.openedIn, ...ids(event.params) } });
};
