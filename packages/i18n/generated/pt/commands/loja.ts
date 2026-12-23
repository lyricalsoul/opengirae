// written by bun run i18n:build, edit texts/commands/loja.pkl instead
export default {
  "title": "Loja",
  "description": "compre itens de perfil e participe de leilões",
  "commands": {
    "loja": {
      "description": "Abre a loja no mini app",
      "usage": "/loja",
      "subs": {}
    },
    "inv": {
      "description": "Abre o seu inventário no mini app",
      "usage": "/inv",
      "subs": {}
    },
    "bg": {
      "description": "Vê ou busca papéis de parede na loja",
      "usage": "/bg [ID ou busca]",
      "subs": {}
    },
    "sticker": {
      "description": "Vê ou busca stickers na loja",
      "usage": "/sticker [ID ou busca]",
      "subs": {}
    },
    "comprar": {
      "description": "Compra um item da loja",
      "usage": "/comprar <ID do item>",
      "subs": {}
    },
    "reembolsar": {
      "description": "Devolve um item da loja comprado há menos de 1 hora",
      "usage": "/reembolsar [ID do item]",
      "subs": {}
    },
    "leilao": {
      "description": "Cria, cancela, mostra ou dá lance em leilões de cards",
      "usage": "/leilao [<ID> | criar <id ou nome do card> | cancelar [ID] | lance <ID> [valor] | wish [id ou nome do card]]",
      "subs": {}
    }
  }
} as const
