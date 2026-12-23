// written by bun run i18n:build, edit texts/commands/trocas.pkl instead
export default {
  "title": "Trades",
  "description": "trade, give away and choose what's up for trade",
  "commands": {
    "trade": {
      "description": "Starts a card trade with someone",
      "usage": "/trade (as a reply to the person, or /trade @user)",
      "subs": {}
    },
    "strade": {
      "description": "Offers one card for another, without opening a trade",
      "usage": "/strade <card you offer> <card you want> (as a reply to the person)",
      "subs": {}
    },
    "add": {
      "description": "Adds cards to the current trade",
      "usage": "/add <card name or ID> [ID2 ID3 ...] (ID:2 adds 2 copies)",
      "subs": {}
    },
    "remove": {
      "description": "Takes cards out of the current trade",
      "usage": "/remove <card name or ID> [ID2 ID3 ...] (ID:2 takes out 2 copies)",
      "subs": {}
    },
    "doar": {
      "description": "Gives cards to someone else",
      "usage": "/doar <user ID or name> <card ID or name> [id2 id3 ...] (ID:15 gives 15 copies; * gives everything; also works as a reply to the person)",
      "subs": {}
    },
    "doarclc": {
      "description": "Gives away every card you have from a collection",
      "usage": "/doarclc <user ID or name> <collection name or ID> (or as a reply to the person)",
      "subs": {}
    },
    "troco": {
      "description": "Marks cards as up for trade. On its own, lists the ones you've marked",
      "usage": "/troco [card ID or name] [id2 id3 ...]",
      "subs": {}
    },
    "naotroco": {
      "description": "Marks cards as not for trade. On its own, lists the ones you've marked",
      "usage": "/naotroco [card ID or name] [id2 id3 ...]",
      "subs": {}
    },
    "trococat": {
      "description": "Marks every card you have from a collection as up for trade",
      "usage": "/trococat <collection ID or name>",
      "subs": {}
    },
    "naotrococat": {
      "description": "Marks every card you have from a collection as not for trade",
      "usage": "/naotrococat <collection ID or name>",
      "subs": {}
    },
    "autotroca": {
      "description": "Chooses whether new cards arrive already up for trade",
      "usage": "/autotroca",
      "subs": {}
    }
  }
} as const
