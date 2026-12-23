// written by bun run i18n:build, edit texts/replies/girar.pkl instead
export default {
  "alreadyBatch": "You're already drawing a batch. Wait for the message with the summary. 🎰",
  "welcome": "🎲 Hi, **{name}**! Welcome back. Ready to draw?\n🎨 You have **{left}** of **{max}** draws left.\n\n🕹 Pick a category:",
  "expired": "⏱ Your selection expired. Use /girar again.",
  "noCollections": "There are no collections available in this category!",
  "pickCollection": "🎰 Pick a collection from **{category}**:",
  "noCards": "There were no cards in that category... one less draw for you...",
  "unknownCollection": "Unknown",
  "won": "🎰 Congratulations, you won and get to keep:",
  "noCategories": "There are no categories to draw from right now.",
  "outOfDraws": "Ah... I'm so sorry, but you've used all your draws for now. 😣\nYou'll get more **{when}**.",
  "nothingDrawn": "No cards came out this time... try again later. 😔",
  "summary": {
    "one": "🎲 You used **{count}** draw! Here's what you won:",
    "other": "🎲 You used **{count}** draws! Here's what you won:"
  },
  "categoryUnavailable": "You can't draw from that category right now.",
  "noFavorites": "You haven't picked a favorite collection yet. Use `/quero ID or name` or pick one in the web app (`/cols`) before using `/girarauto`.",
  "favoritesUnavailable": "Your favorite collections are in categories that aren't available right now. Pick others with `/quero` before using `/girarauto`.",
  "discoteca": {
    "empty": "There are no albums or singles to draw yet.",
    "pickGenre": "💽 Pick a genre from the Discoteca:",
    "noEntries": "There were no albums or singles in that genre... one less draw for you..."
  }
} as const
