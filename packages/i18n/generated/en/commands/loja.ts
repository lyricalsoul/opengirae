// written by bun run i18n:build, edit texts/commands/loja.pkl instead
export default {
  "title": "Store",
  "description": "buy profile items and take part in auctions",
  "commands": {
    "loja": {
      "description": "Opens the store in the mini app",
      "usage": "/loja",
      "subs": {}
    },
    "inv": {
      "description": "Opens your inventory in the mini app",
      "usage": "/inv",
      "subs": {}
    },
    "bg": {
      "description": "Shows or searches the store's backgrounds",
      "usage": "/bg [ID or search]",
      "subs": {}
    },
    "sticker": {
      "description": "Shows or searches the store's stickers",
      "usage": "/sticker [ID or search]",
      "subs": {}
    },
    "comprar": {
      "description": "Buys an item from the store",
      "usage": "/comprar <item ID>",
      "subs": {}
    },
    "reembolsar": {
      "description": "Returns a store item bought less than 1 hour ago",
      "usage": "/reembolsar [item ID]",
      "subs": {}
    },
    "leilao": {
      "description": "Creates, cancels, shows or bids on card auctions",
      "usage": "/leilao [<ID> | criar <card ID or name> | cancelar [ID] | lance <ID> [amount] | wish [card ID or name]]",
      "subs": {}
    }
  }
} as const
