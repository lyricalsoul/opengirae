// pure, so the site can use it too
export const REPORT_REASONS = ['scam', 'offense', 'sexual', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORTS_PER_DAY = 20;

export const MUTE_DAYS = [1, 7, 30] as const;
export const MAX_BAN_REASON = 300;

export const MAX_MESSAGE = 200;
export const MESSAGE_DAYS = 90;
export const REPORT_DAYS = 365;
