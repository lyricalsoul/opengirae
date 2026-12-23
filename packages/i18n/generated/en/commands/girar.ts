// written by bun run i18n:build, edit texts/commands/girar.pkl instead
export default {
  "title": "Draws",
  "description": "draw cards, collect your daily and look after your coins",
  "commands": {
    "girar": {
      "description": "Try your luck and draw a card!",
      "usage": "/girar",
      "subs": {
        "*": "Spends all the draws you have left"
      }
    },
    "girarauto": {
      "description": "Draws automatically from the categories of your favorite collections",
      "usage": "/girarauto <amount|*|all> [category]",
      "subs": {}
    },
    "quero": {
      "description": "Adds or removes a favorite collection for /girarauto. On its own, lists yours",
      "usage": "/quero [collection ID or name]",
      "subs": {}
    },
    "daily": {
      "description": "Collects your daily coins",
      "usage": "/daily",
      "subs": {}
    },
    "balance": {
      "description": "Shows how many coins and cards you have",
      "usage": "/balance",
      "subs": {}
    },
    "pix": {
      "description": "Sends coins to someone else",
      "usage": "/pix <user ID or name> <amount> (* sends everything; also works as a reply to the person)",
      "subs": {}
    },
    "receita": {
      "description": "Shows how much is in Giraê's treasury and how much you've put in",
      "usage": "/receita",
      "subs": {}
    },
    "clear": {
      "description": "Cancels pending draws, trades or uploads",
      "usage": "/clear",
      "subs": {}
    }
  }
} as const
