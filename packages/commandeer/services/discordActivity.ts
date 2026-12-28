// the links and the command list both go by it
export const activityEnabled = () =>
  process.env.DISCORD_ACTIVITY === '1' && !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)
