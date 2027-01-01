import type { ChatMessage } from '@girae/database/chat';
import type { ChatRefusal } from '@girae/database/chatRules';

// the bell without reloading, and the chat. of notices the live service only says how many are new and the id of the newest, and the page asks the site for the rest.
// without the service everything works, and the number changes when a page is opened

// `chats`: new messages in conversations
type News = { unread: number; newest: number; chats?: number };
type Refusal = ChatRefusal | 'error';

// what is heard in a room of the chat. `offline`: until `room` comes again, nothing is
export type Heard =
	| { room: number; closed?: boolean } | { said: ChatMessage } | { gone: number } | { here: number } | { typing: { id: number; displayName: string } } | { stopped: number }
	| { refused: Refusal; ref?: string; wait?: number } | { offline: true };
type Asked = { do: 'enter'; room: number } | { do: 'leave' | 'read' | 'typing' | 'stopped' } | { do: 'say'; ref: string; text: string; offers: number[]; wants: number[] };

const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;

// only the browser writes it: on the server it would be shared by everyone
export const news = $state<{ now?: News }>({});

let current: WebSocket | undefined;
let room: { id: number; hear: (what: Heard) => void } | undefined;

export const tell = (what: Asked) => void (current?.readyState === WebSocket.OPEN && current.send(JSON.stringify(what)));

// stays in the room through lost connections, until what it returns is called
export function enter(id: number, hear: (what: Heard) => void): () => void {
	const mine = (room = { id, hear });
	tell({ do: 'enter', room: id });
	return () => {
		if (room !== mine) return;
		room = undefined;
		tell({ do: 'leave' });
	};
}

function heard(what: News | Heard) {
	if ('unread' in what) news.now = what;
	// too many rooms at once
	else if ('refused' in what && !what.ref) setTimeout(() => room && tell({ do: 'enter', room: room.id }), what.wait);
	else room?.hear(what);
}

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
		socket.onopen = () => {
			socket?.send(ticket);
			current = socket;
			if (room) tell({ do: 'enter', room: room.id });
		};
		socket.onmessage = ({ data }) => {
			wait = FIRST_WAIT_MS;
			heard(JSON.parse(data));
		};
		socket.onclose = () => {
			if (current === socket) {
				current = undefined;
				room?.hear({ offline: true });
			}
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
