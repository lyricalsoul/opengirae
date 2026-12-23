// written by bun run i18n:build, edit texts/replies/arguments.pkl instead
export default {
  "notFound": {
    "card": {
      "id": "I couldn't find a card with that ID.",
      "name": "I couldn't find a card with that name."
    },
    "subcategory": {
      "id": "I couldn't find a collection with that ID.",
      "name": "I couldn't find a collection with that name."
    },
    "album": {
      "id": "I couldn't find an album with that ID.",
      "name": "I couldn't find an album with that name."
    },
    "single": {
      "id": "I couldn't find a single with that ID.",
      "name": "I couldn't find a single with that name."
    },
    "entry": {
      "id": "I couldn't find a Discoteca item with that ID.",
      "name": "I couldn't find a Discoteca item with that name."
    },
    "background": {
      "id": "I couldn't find a wallpaper with that ID.",
      "name": "I couldn't find a wallpaper with that name."
    },
    "sticker": {
      "id": "I couldn't find a sticker with that ID.",
      "name": "I couldn't find a sticker with that name."
    }
  },
  "category": "I couldn't find that category. These are the ones available:",
  "genre": "I couldn't find that genre. These are the ones available:",
  "artist": "I couldn't find that artist.",
  "results": "🔎 **{count}** results found:",
  "moreResults": "_and {count} more..._",
  "useId": "Use the ID to pick one.",
  "tooManyIds": "You can only pick up to {max} at a time.",
  "price": "{price} coins",
  "hexColor": "I couldn't find a valid HEX code. 😔",
  "emoji": "🤔 Please send a real emoji.",
  "username": "I couldn't find the user @{name}.",
  "usernameNotLinked": "@{name} doesn't have an account linked on this platform.",
  "userId": "I couldn't find a user with ID {id}.",
  "userIdNotLinked": "User {id} doesn't have an account linked on this platform."
} as const
