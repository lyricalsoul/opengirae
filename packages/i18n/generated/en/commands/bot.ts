// written by bun run i18n:build, edit texts/commands/bot.pkl instead
export default {
  "title": "Bot",
  "description": "account, help and status",
  "commands": {
    "start": {
      "description": "Opens a private chat with the bot",
      "subs": {}
    },
    "commands": {
      "description": "Shows the bot's commands, by category",
      "usage": "/commands",
      "subs": {}
    },
    "link": {
      "description": "Links your account to another platform (Telegram/Discord)",
      "usage": "/link [code]",
      "subs": {}
    },
    "idioma": {
      "description": "Picks the language the bot speaks with you",
      "subs": {}
    },
    "ping": {
      "description": "Checks whether the bot is online",
      "usage": "/ping",
      "subs": {
        "pong": "Replies with ping"
      }
    }
  }
} as const
