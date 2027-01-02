import { browser, version } from '$app/env';
import { reporter } from './tombo.js';

// undefined without an address, and then nothing is sent
export const reportTo = (url: string | undefined) => (url ? reporter({ url, service: browser ? 'site' : 'site-server', version }) : undefined);
