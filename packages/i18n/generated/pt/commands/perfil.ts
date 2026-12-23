// written by bun run i18n:build, edit texts/commands/perfil.pkl instead
export default {
  "title": "Perfil",
  "description": "personalize seu perfil e veja os rankings",
  "commands": {
    "profile": {
      "description": "Mostra o seu perfil ou o de outra pessoa",
      "usage": "/profile [@usuário]",
      "subs": {
        "edit": "Mostra como editar seu perfil",
        "emo": "Ativa ou desativa os emojis do seu perfil",
        "album": "Mostra a capa do seu álbum favorito no lugar do sticker",
        "privacidade": "Ativa ou desativa o modo privado"
      }
    },
    "bio": {
      "description": "Define sua biografia do perfil",
      "usage": "/bio <texto>",
      "subs": {}
    },
    "favcard": {
      "description": "Define seu card favorito",
      "usage": "/favcard <nome ou ID do card>",
      "subs": {}
    },
    "favcolor": {
      "description": "Define sua cor favorita do perfil",
      "usage": "/favcolor <#hex>",
      "subs": {}
    },
    "favalbum": {
      "description": "Define seu álbum favorito",
      "usage": "/favalbum <nome ou ID do álbum>",
      "subs": {}
    },
    "favsingle": {
      "description": "Define seu single favorito",
      "usage": "/favsingle <nome ou ID do single>",
      "subs": {}
    },
    "rep": {
      "description": "Dá 1 ponto de reputação a outra pessoa, uma vez por dia",
      "usage": "/rep @usuário (ou em resposta ao usuário)",
      "subs": {}
    },
    "rank": {
      "description": "Mostra os rankings da Giraê",
      "usage": "/rank <rep|dinheiro|cards|cativeiros|maiscat>",
      "subs": {
        "rep": "Ranking de reputação",
        "dinheiro": "Ranking de dinheiro",
        "cards": "Ranking de cartas",
        "cativeiros": "Ranking de cards mais repetidos",
        "maiscat": "Ranking de quantidade de cativeiros"
      }
    },
    "privacy": {
      "description": "Liga ou desliga o modo privado, que esconde seu perfil, cards e lista de desejos",
      "usage": "/privacy",
      "subs": {}
    }
  }
} as const
