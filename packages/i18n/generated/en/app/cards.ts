// written by bun run i18n:build, edit texts/app/cards.pkl instead
export default {
  "title": "Cards",
  "titleOf": "{name}'s cards",
  "private": "This player's cards are private. 🔒",
  "select": "Select",
  "searchAny": "Search any card...",
  "wishlist": "Wish list",
  "wishlistEmpty": "No cards on the wish list.",
  "orderFailed": "Couldn't save the order.",
  "addWish": "Add to wish list",
  "removeWish": "Remove from wish list",
  "wishFailed": "Couldn't change the wish list. Try again.",
  "copyId": "Copy card ID",
  "copyFailed": "Couldn't copy it. The ID is {id}.",
  "favorite": "Make it your favorite",
  "isFavorite": "Your current favorite",
  "markTradable": "Mark as tradeable",
  "markNotTradable": "Mark as not tradeable",
  "notTradable": "Not tradeable",
  "discard": "Discard",
  "delete": "Delete",
  "deleteCard": "Delete card",
  "quantity": "How many to discard",
  "estimate": "You'll get about {coins} coins. This can't be undone.",
  "noLongerOwned": "You no longer have some of these cards. Nothing was discarded.",
  "notThatMany": "You no longer have that many copies of this card.",
  "discardFailed": "Couldn't confirm it. Check your cards before trying again.",
  "selected": {
    "one": "{count} selected (~{coins} coins)",
    "other": "{count} selected (~{coins} coins)"
  },
  "deleteTitle": {
    "one": "Delete card?",
    "other": "Delete {count} cards?"
  },
  "rarities": {
    "Comum": "Common",
    "Raro": "Rare",
    "Lendário": "Legendary"
  }
} as const
