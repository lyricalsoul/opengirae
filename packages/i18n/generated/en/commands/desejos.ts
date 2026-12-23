// written by bun run i18n:build, edit texts/commands/desejos.pkl instead
export default {
  "title": "Wish list",
  "description": "build your wish list and compare it with other people's",
  "commands": {
    "wish": {
      "description": "Shows or edits your wish list",
      "usage": "/wish [card ID or name]",
      "subs": {}
    },
    "compare": {
      "description": "Shows what you have that the other person wants, and the other way around",
      "usage": "/compare @user (or as a reply to the person)",
      "subs": {}
    },
    "wlcat": {
      "description": "Adds or removes every card of a subcategory on your wish list",
      "usage": "/wlcat <subcategory ID or name>",
      "subs": {}
    },
    "wishfaltanteclc": {
      "description": "Adds every card you're missing from a collection to your wish list",
      "usage": "/wishfaltanteclc <collection name or ID>",
      "subs": {}
    },
    "cwl": {
      "description": "Clears your whole wish list, or takes specific cards off it",
      "usage": "/cwl [card ID or name]",
      "subs": {}
    }
  }
} as const
