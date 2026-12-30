// the bell without reloading. the live service only says how many are new and the id of the newest, and the page asks the site for the rest.
// without the service everything works, and the number changes when a page is opened

type News = { unread: number; newest: number };

const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

// only the browser writes it: on the server it would be shared by everyone
export const news = $state<{ now?: News }>({});

// keeps one connection open until what it returns is called
export function listen(): () => void {
	let socket: WebSocket | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wait = FIRST_WAIT_MS;
	let over = false;

	const again = () => {
		if (over) return;
		clearTimeout(timer);
		// not all at the same moment, after the service restarts
		timer = setTimeout(connect, wait * (0.5 + Math.random()));
		wait = Math.min(wait * 2, LONGEST_WAIT_MS);
	};
	async function connect() {
		// a tab nobody looks at asks again once it's back
		if (over || document.hidden) return;
		const res = await fetch('/api/player/live', { method: 'POST' }).catch(() => null);
		// off, or signed out: nothing to wait for
		if (res?.status === 404 || res?.status === 401) return;
		if (!res?.ok) return again();
		const { url, ticket } = await res.json();
		if (over) return;
		socket = new WebSocket(url);
		socket.onopen = () => socket?.send(ticket);
		socket.onmessage = ({ data }) => {
			wait = FIRST_WAIT_MS;
			news.now = JSON.parse(data);
		};
		socket.onclose = () => {
			socket = undefined;
			again();
		};
	}
	const back = () => {
		if (document.hidden || socket) return;
		clearTimeout(timer);
		void connect();
	};
	document.addEventListener('visibilitychange', back);
	void connect();
	return () => {
		over = true;
		clearTimeout(timer);
		document.removeEventListener('visibilitychange', back);
		socket?.close();
	};
}
