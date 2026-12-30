import type { Router } from '#lib/trpc/router.ts';
import { createTRPCProxyClient, httpBatchLink } from '@trpc/client';

// only for the browser. a page's data on the server comes from `createCaller`
const client = createTRPCProxyClient<Router>({ links: [httpBatchLink({ url: '/trpc' })] });

export const trpc = () => client;
