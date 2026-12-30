// limits and rules of the site's own accounts, with no db imports, so the browser can use them too

export const CODE_LENGTH = 6;
export const CODE_MINUTES = 10;
// 5 guesses at a million codes, and CODES_PER_EMAIL_DAY of them a day: about 1 in 20,000 for someone who tries all day
export const CODE_ATTEMPTS = 5;
export const CODE_WAIT_SECONDS = 60;
export const CODES_PER_EMAIL_HOUR = 5;
export const CODES_PER_EMAIL_DAY = 10;
// a phone carrier puts many people behind one IP, so these are high on purpose
export const CODES_PER_NETWORK_HOUR = 40;
// everyone together. it stops someone with many IPs from using us to fill inboxes, or the bill
export const CODES_PER_HOUR = 600;
// to write a name after the code
export const SIGNUP_MINUTES = 30;
export const ACCOUNTS_PER_NETWORK_DAY = 10;

export const FIRST_CARD_DAYS = 30;
export const FIRST_CARDS_PER_NETWORK_DAY = 40;
// with the copies given to browsers that look the same, which cost nothing but a row
export const FIRST_CARD_ROWS_PER_NETWORK_DAY = 400;
export const PENDING_SESSION_DAYS = 30;

// what is kept about someone, and for how long. the privacy policy has to say the same
export const SIGNAL_DAYS = 180;
export const REJECTED_DAYS = 90;

export const MAX_WEB_NAME = 24;

export type SignalKind = 'device' | 'browser' | 'network';

// null when it can't be an address. deliberately narrow: what passes goes to the mail service and into a header
export function normalizeEmail(value: string): string | null {
  const email = value.trim().normalize('NFKC').toLowerCase();
  if (email.length < 6 || email.length > 254) return null;
  const [local, domain, ...rest] = email.split('@');
  if (!local || !domain || rest.length || local.length > 64) return null;
  if (!/^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9_%+-])?$/.test(local) || local.includes('..')) return null;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain) ? email : null;
}

// the same for giro01@x.com, giro.02@x.com and giro+3@x.com. only to point them out to staff: they are different addresses
export function emailStem(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.split('+')[0]!.replace(/[\d._-]/g, '')}@${domain}`;
}

// too short to mean anything: 12@x.com and 34@x.com
export const stemSays = (stem: string) => stem.split('@')[0]!.length >= 3;

// null when nothing readable is left. other players see it in groups, so nothing that hides or reverses text gets in
export function cleanWebName(value: string): string | null {
  const name = value.normalize('NFC')
    .replace(/[\p{Cc}\p{Cs}\p{Co}\p{Cn}\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]/gu, ' ')
    // more than 2 accents on one letter is zalgo
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name) && [...name].length <= MAX_WEB_NAME ? name : null;
}

// how many other accounts share each thing with this one
export type SignalMatches = Record<SignalKind | 'email', number>;
export type Risk = 'none' | 'look' | 'repeated';

// only sorts the queue and colors it, nothing is refused by it. two phones of the same model look the same to `browser`,
// and neighbours share a `network`, so neither of them alone says much
export function riskOf(m: SignalMatches): Risk {
  if (m.device > 0 || (m.browser > 0 && m.network > 0)) return 'repeated';
  return m.network > 0 || m.browser > 0 || m.email > 0 ? 'look' : 'none';
}
