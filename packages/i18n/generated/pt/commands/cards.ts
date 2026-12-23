// written by bun run i18n:build, edit texts/commands/cards.pkl instead
export default {
  "title": "Cards",
  "description": "veja seus cards, coleções e cativeiros",
  "commands": {
    "card": {
      "description": "Mostra um card",
      "usage": "/card <nome ou ID do card>",
      "subs": {}
    },
    "cts": {
      "description": "Lista os seus cards",
      "usage": "/cts",
      "subs": {}
    },
    "cards": {
      "description": "Abre os seus cards no mini app",
      "usage": "/cards",
      "subs": {}
    },
    "duplicados": {
      "description": "Mostra seus cards duplicados",
      "usage": "/duplicados",
      "subs": {}
    },
    "cat": {
      "description": "Mostra uma categoria e suas subcategorias",
      "usage": "/cat [nome ou ID da categoria]",
      "subs": {}
    },
    "clc": {
      "description": "Mostra uma subcategoria e seus cards",
      "usage": "/clc <nome ou ID da subcategoria>",
      "subs": {}
    },
    "clcimg": {
      "description": "Mostra os cards de uma subcategoria um por um, com imagem",
      "usage": "/clcimg <nome ou ID da subcategoria>",
      "subs": {}
    },
    "cols": {
      "description": "Abre o progresso das suas coleções no mini app",
      "usage": "/cols",
      "subs": {}
    },
    "del": {
      "description": "Descarta cards em troca de moedas",
      "usage": "/del <ID> [ID2] [ID3] ... (ID:15 descarta 15 cópias)",
      "subs": {}
    },
    "delclc": {
      "description": "Descarta todos os cards que você tem de uma coleção em troca de moedas",
      "usage": "/delclc <nome ou ID da coleção>",
      "subs": {}
    },
    "cativeiros": {
      "description": "Mostra os cards que você já pode personalizar por ter cópias suficientes",
      "usage": "/cativeiros",
      "subs": {}
    },
    "upload": {
      "description": "Troca a imagem de um card do seu cativeiro por uma foto ou vídeo",
      "usage": "/upload <id do card> (quotando um vídeo ou foto)",
      "subs": {}
    },
    "emojicard": {
      "description": "Põe um emoji em um card do seu cativeiro",
      "usage": "/emojicard <id do card> <emoji>",
      "subs": {
        "remover": "Remove o emoji personalizado de um card"
      }
    }
  }
} as const
