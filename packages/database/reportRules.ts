// pure, so the site can use it too
export const REPORT_REASONS = ['scam', 'offense', 'sexual', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORTS_PER_DAY = 20;

export const MUTE_DAYS = [1, 7, 30] as const;
export const MAX_BAN_REASON = 300;

export const MAX_MESSAGE = 200;
export const MAX_KINDS_PER_GIFT = 50;
// an address in a message is how most scams start
export const hasLink = (text: string) => /https?:|www\.|[\p{L}\p{N}_-]+\.(com|net|org|br|io|me|gg|app|xyz|site|online|shop|store|link|ly|co|tv|info|club|top|dev|ru|click|live|fun|cc|vip|biz)(?![\p{L}\p{N}_])/iu.test(text);
// whether a message would go, to say so before anyone writes one
export const canSend = (from: { mutedUntil: Date | null }, to: { receiveMessages: boolean }): 'silenced' | 'yes' | 'off' => (from.mutedUntil && from.mutedUntil > new Date() ? 'silenced' : to.receiveMessages ? 'yes' : 'off');
export const MESSAGE_DAYS = 90;
export const REPORT_DAYS = 365;
