// written by bun run i18n:build, edit texts/replies/cards.pkl instead
export default {
  "addToTrade": "➕ Trade this card",
  "removeFromTrade": "➖ Take this card out of the trade",
  "notFound": "I couldn't find that card.",
  "about": "About {name}",
  "owners": {
    "one": "{count} person has this card",
    "other": "{count} people have this card"
  },
  "drawn": {
    "one": "Drawn {count} time",
    "other": "Drawn {count} times"
  },
  "cardsOf": "**{name}**'s cards",
  "total": "Cards in total: `{count}`.",
  "onlyFrom": "🔎 Showing only cards from **{category}** (`{count}` found)",
  "none": "You don't have any cards yet. 😔",
  "link": {
    "yours": "See your cards here",
    "theirs": "See {name}'s cards here",
    "progress": "See your progress here",
    "neverUsed": "That person has never used the bot!",
    "private": "That person has private mode on, so you can't see their cards. 🔒"
  },
  "duplicates": {
    "of": "**{name}**'s duplicate cards",
    "count": {
      "one": "`{count}` duplicate card.",
      "other": "`{count}` duplicate cards."
    },
    "none": "_You don't have any duplicate cards._",
    "howTo": "Use `/troco ID or name` to trade one of them."
  },
  "category": {
    "pick": "Pick a category:",
    "none": "_No collections._",
    "total": "Collections in total: `{count}`.",
    "howTo": "To see one of these collections, use `/clc ID`."
  }
} as const
