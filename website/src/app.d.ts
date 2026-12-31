import type { User, Session } from 'better-auth';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals { user?: User; session?: Session }

		// interface Error {}
		// interface PageData {}
		// `picking`: on a phone, the market's list of items is open over the trade
		interface PageState { picking?: boolean; writing?: boolean }
		// interface Platform {}
	}
}

export {};
