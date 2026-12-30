import { createTRPCProxyClient, httpBatchLink, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import type { Router } from '#lib/trpc/router.ts';
import { credentialHeaders, noticeError } from '#lib/app/credentials.ts';
import { saved } from '#lib/app/wide.svelte.ts';

// a ban or an expiry while the app is open goes back to the gate
const watchAnswers: TRPCLink<Router> = () => ({ next, op }) =>
	observable((observer) =>
		next(op).subscribe({
			next: (value) => {
				observer.next(value);
				if (op.type === 'mutation') saved.times++;
			},
			error: (error) => {
				noticeError(error.message);
				observer.error(error);
			},
			complete: () => observer.complete(),
		})
	);

// the mini app's client on every platform. `telegram` is only the router's name, from when it was the only one
export const telegramTrpc = createTRPCProxyClient<Router>({
	links: [watchAnswers, httpBatchLink({ url: '/trpc', headers: credentialHeaders })],
});
