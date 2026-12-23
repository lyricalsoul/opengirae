// written by bun run i18n:build, edit texts/commands/desejos.pkl instead
export default {
  "title": "Desejos",
  "description": "monte sua lista de desejos e compare com a dos outros",
  "commands": {
    "wish": {
      "description": "Mostra ou edita sua lista de desejos",
      "usage": "/wish [id ou nome do card]",
      "subs": {}
    },
    "compare": {
      "description": "Mostra o que você tem que a outra pessoa quer, e o contrário",
      "usage": "/compare @usuário (ou em resposta ao usuário)",
      "subs": {}
    },
    "wlcat": {
      "description": "Adiciona ou remove todos os cards de uma subcategoria da sua lista de desejos",
      "usage": "/wlcat <id ou nome da subcategoria>",
      "subs": {}
    },
    "wishfaltanteclc": {
      "description": "Adiciona à lista de desejos todos os cards que faltam de uma coleção",
      "usage": "/wishfaltanteclc <nome ou ID da coleção>",
      "subs": {}
    },
    "cwl": {
      "description": "Limpa a lista de desejos inteira, ou remove cards específicos dela",
      "usage": "/cwl [id ou nome do card]",
      "subs": {}
    }
  }
} as const
