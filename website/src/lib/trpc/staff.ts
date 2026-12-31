// the staff's login has no player behind it, so the audit log of the bot has nobody to point at
export const nameOf = (ctx: { user?: { email?: string; name?: string } }) => ctx.user?.email ?? ctx.user?.name ?? 'staff';
