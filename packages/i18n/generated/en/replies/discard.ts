// written by bun run i18n:build, edit texts/replies/discard.pkl instead
export default {
  "invalidId": "`{id}` isn't a valid card ID. No cards were removed.",
  "notEnough": "You don't have enough of those cards.",
  "ask": {
    "one": "🗑 Discard this card?",
    "other": "🗑 Discard {count} cards?"
  },
  "askCollection": {
    "one": "🗑 Discard your whole **{name}** collection (**{count}** card)?",
    "other": "🗑 Discard your whole **{name}** collection (**{count}** cards)?"
  },
  "reward": "You'll get **{coins}** coins. This can't be undone.",
  "cancelled": "❌ Discard cancelled.",
  "changed": "You no longer have enough of card `{id}`. No cards were removed. Try again.",
  "done": {
    "one": "🗑 Card discarded. You got **{coins}** coins.",
    "other": "🗑 {count} cards discarded. You got **{coins}** coins."
  },
  "emptyCollection": "You don't have any cards from the **{name}** collection to discard.",
  "collectionDone": {
    "one": "🗑 **{name}** collection discarded (**{count}** card). You got **{coins}** coins.",
    "other": "🗑 **{name}** collection discarded (**{count}** cards). You got **{coins}** coins."
  }
} as const
