// written by bun run i18n:build, edit texts/commands/girar.pkl instead
export default {
  "title": "Giros",
  "description": "gire cards, colete seu daily e cuide das moedas",
  "commands": {
    "girar": {
      "description": "Tente a sorte e puxe uma carta!",
      "usage": "/girar",
      "subs": {
        "*": "Gasta todos os giros que você ainda tem"
      }
    },
    "girarauto": {
      "description": "Gira automaticamente nas categorias das suas coleções favoritas",
      "usage": "/girarauto <quantidade|*|all|tudo> [categoria]",
      "subs": {}
    },
    "quero": {
      "description": "Marca ou desmarca uma coleção favorita para o /girarauto. Sozinho, lista as suas",
      "usage": "/quero [id ou nome da coleção]",
      "subs": {}
    },
    "daily": {
      "description": "Coleta recompensa diária de moedas",
      "usage": "/daily",
      "subs": {}
    },
    "balance": {
      "description": "Mostra quantas moedas e quantos cards você tem",
      "usage": "/balance",
      "subs": {}
    },
    "pix": {
      "description": "Faz um pix de moedas para outro usuário",
      "usage": "/pix <ID ou nome do usuário> <quantidade> (* envia tudo; também funciona em resposta ao usuário)",
      "subs": {}
    },
    "receita": {
      "description": "Mostra o total do tesouro da Giraê e quanto você já contribuiu",
      "usage": "/receita",
      "subs": {}
    },
    "clear": {
      "description": "Cancela giros, trocas ou uploads pendentes",
      "usage": "/clear",
      "subs": {}
    }
  }
} as const
