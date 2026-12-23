// written by bun run i18n:build, edit texts/commands/cards.pkl instead
export default {
  "title": "Cards",
  "description": "see your cards, collections and cativeiros",
  "commands": {
    "card": {
      "description": "Shows a card",
      "usage": "/card <card name or ID>",
      "subs": {}
    },
    "cts": {
      "description": "Lists your cards",
      "usage": "/cts",
      "subs": {}
    },
    "cards": {
      "description": "Opens your cards in the mini app",
      "usage": "/cards",
      "subs": {}
    },
    "duplicados": {
      "description": "Shows your duplicate cards",
      "usage": "/duplicados",
      "subs": {}
    },
    "cat": {
      "description": "Shows a category and its subcategories",
      "usage": "/cat [category name or ID]",
      "subs": {}
    },
    "clc": {
      "description": "Shows a subcategory and its cards",
      "usage": "/clc <subcategory name or ID>",
      "subs": {}
    },
    "clcimg": {
      "description": "Shows the cards of a subcategory one by one, with pictures",
      "usage": "/clcimg <subcategory name or ID>",
      "subs": {}
    },
    "cols": {
      "description": "Opens your collection progress in the mini app",
      "usage": "/cols",
      "subs": {}
    },
    "del": {
      "description": "Discards cards in exchange for coins",
      "usage": "/del <ID> [ID2] [ID3] ... (ID:15 discards 15 copies)",
      "subs": {}
    },
    "delclc": {
      "description": "Discards every card you have from a collection in exchange for coins",
      "usage": "/delclc <collection name or ID>",
      "subs": {}
    },
    "cativeiros": {
      "description": "Shows the cards you have enough copies of to customize",
      "usage": "/cativeiros",
      "subs": {}
    },
    "upload": {
      "description": "Swaps the picture of a card in your cativeiro for a photo or video",
      "usage": "/upload <card ID> (as a reply to a video or photo)",
      "subs": {}
    },
    "emojicard": {
      "description": "Puts an emoji on a card in your cativeiro",
      "usage": "/emojicard <card ID> <emoji>",
      "subs": {
        "remover": "Removes the custom emoji from a card"
      }
    }
  }
} as const
