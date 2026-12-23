// written by bun run i18n:build, edit texts/replies/daily.pkl instead
export default {
  "alreadyCollected": "You've already collected your daily today. 😊\nCome back in {hours} and {minutes}.",
  "hours": {
    "one": "{count} hour",
    "other": "{count} hours"
  },
  "minutes": {
    "one": "{count} minute",
    "other": "{count} minutes"
  },
  "days": {
    "one": "{count} day",
    "other": "{count} days"
  },
  "got": "💰 You got **{coins}** coins! 💰",
  "weekly": "🔥 I see you've collected your daily for a whole week! Such dedication...\nI gave you extra money for the effort.",
  "monthly": "🥵 I see you've collected your daily for a whole month! Such dedication...\nI raised your draw limit by {draws} and gave you extra money for the effort.",
  "nextBonus": "📆 Keep collecting your daily for **{days}** more to get a bonus.",
  "streak": "🚒 **{days}** in a row"
} as const
