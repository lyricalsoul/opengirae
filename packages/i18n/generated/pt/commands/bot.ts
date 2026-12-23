// written by bun run i18n:build, edit texts/commands/bot.pkl instead
export default {
  "title": "Bot",
  "description": "conta, ajuda e status",
  "commands": {
    "start": {
      "description": "Abre uma conversa privada com a bot",
      "subs": {}
    },
    "commands": {
      "description": "Mostra os comandos da bot, por categoria",
      "usage": "/commands",
      "subs": {}
    },
    "link": {
      "description": "Vincula sua conta a outra plataforma (Telegram/Discord)",
      "usage": "/link [código]",
      "subs": {}
    },
    "idioma": {
      "description": "Escolhe o idioma em que a bot fala com você",
      "subs": {}
    },
    "ping": {
      "description": "Verifica se a bot está online",
      "usage": "/ping",
      "subs": {
        "pong": "Responde com ping"
      }
    }
  }
} as const
