// @ts-nocheck: what it gives is typed below, and its inside isn't for the project it was copied to
// what a page or a service needs to report its errors. copy it into the project.
// report() only puts the error in a list: nothing waits for it, it never throws, and if tombo is down the list stops growing
const MAX_WAITING = 100;
const MAX_CHARS = 50_000; // a page that is closing can send 64 KB
const NOISE = /^(Script error\.?|ResizeObserver loop)|AbortError|(chrome|moz|safari-web)-extension:/;

/** @param {{ url: string, service?: string, version?: string, wait?: number, read?: (file: string) => Promise<string> }} options `read` is for services: with it, each report takes the lines of code around the error */
export function reporter({ url, service = '', version = '', wait = 1000, read }) {
	let waiting = [];
	let timer;
	let sending = Promise.resolve();

	/** @param {unknown} error @param {{ kind?: string, where?: string, user?: string | number, context?: Record<string, string | number | boolean | null | undefined> }} [about] */
	function report(error, about = {}) {
		try {
			if (waiting.length >= MAX_WAITING) return;
			const stack = String(error?.stack ?? '').slice(0, 8000);
			const one = { text: JSON.stringify({ ...about, message: String(error?.message || error?.code || error?.name || error), stack }) };
			waiting.push(one);
			if (read) one.ready = code(read, stack).then((source) => (one.text = `${one.text.slice(0, -1)},"source":${JSON.stringify(source)}}`)).catch(() => {});
			timer ??= setTimeout(flush, wait);
			timer.unref?.(); // a service can still stop while this waits
		} catch {}
	}

	// everything that is waiting. a service calls it before it stops, and waits 3 seconds at most
	function flush() {
		clearTimeout(timer);
		timer = undefined;
		const all = waiting;
		waiting = [];
		const reading = all.flatMap((one) => one.ready ?? []);
		// a page that is closing can't wait, and it never reads
		if (reading.length) sending = Promise.all([sending, Promise.all(reading).then(() => send(all))]);
		else send(all);
		return sending;
	}

	function send(all) {
		let last;
		while (all.length) {
			let size = 0;
			let n = 0;
			while (n < all.length && n < 50 && (n === 0 || size + all[n].text.length < MAX_CHARS)) size += all[n++].text.length;
			const body = `{"service":${JSON.stringify(service)},"version":${JSON.stringify(version)},"reports":[${all.splice(0, n).map((one) => one.text)}]}`;
			// text/plain, so a browser doesn't ask first, and keepalive, so it goes even if the page closes. it isn't tried again
			const sent = fetch(url, { method: 'POST', body, headers: { 'content-type': 'text/plain' }, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(3000) })
				.then((res) => res.body?.cancel(), () => {});
			last = Promise.all([last, sent]);
		}
		sending = Promise.all([sending, last]);
		return last;
	}

	report.flush = flush;
	return report;
}

// 3 lines before and 2 after. only code files: what someone typed can end up in a stack, and it shouldn't choose what is read
async function code(read, stack) {
	const [, file, at] = [...stack.matchAll(/(?:\(|at |@)(?:file:\/\/)?(\/[^\s()]+\.(?:[cm]?[jt]sx?|svelte)):(\d+):\d+/g)].find(([, file]) => !file.includes('node_modules')) ?? [];
	if (!file) return null;
	const text = await read(file);
	const line = Number(at);
	const from = Math.max(1, line - 3);
	const lines = text.length < 1_000_000 ? text.split('\n').slice(from - 1, line + 2).map((l) => l.slice(0, 200)) : [];
	return lines.length ? { file, line, from, lines } : null;
}

// what the page is open in. only names and the big version: the whole text says more about someone than an error needs
export function visitor() {
	const ua = navigator.userAgent;
	const [, name, version] = /(Edg|OPR|SamsungBrowser|Firefox|FxiOS|CriOS|Chrome)\w*\/(\d+)/.exec(ua.replace(/Chrome(?=.*(Edg|OPR|SamsungBrowser))/, '')) ?? [, 'Safari', /Version\/(\d+)/.exec(ua)?.[1] ?? ''];
	const names = { Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Samsung Internet', FxiOS: 'Firefox', CriOS: 'Chrome' };
	const [, on = 'another system'] = /(iPhone|iPad|Android|Windows|Mac|Linux(?!.*Android))/.exec(ua) ?? [];
	return { browser: `${names[name] ?? name} ${version}`.trim() + ` on ${on}`, language: navigator.language };
}

// only for pages: what nobody caught. the same error is said once, and 10 of them at most, so a loop stays quiet
/** @param {ReturnType<typeof reporter>} report @param {() => object} about what goes with each one: where, user and context */
export function watch(report, about = () => ({ where: location.pathname })) {
	const said = new Set();
	const once = (kind, error, at = '') => {
		const message = String(error?.message || error?.name || error || '');
		if (!message || NOISE.test(message) || NOISE.test(String(error?.stack ?? at)) || said.has(message) || said.size >= 10) return;
		said.add(message);
		const more = about();
		report(error?.stack ? error : { message, stack: at }, { kind, ...more, context: { ...visitor(), ...more.context } });
	};
	addEventListener('error', (e) => e.message && once('crash', e.error ?? e.message, `${e.filename}:${e.lineno}:${e.colno}`));
	addEventListener('unhandledrejection', (e) => once('crash', e.reason));
	addEventListener('pagehide', report.flush);
}
