// written by bun run i18n:build, edit texts/commands/trocas.pkl instead
export default {
  "title": "Trocas",
  "description": "troque, doe e escolha o que é trocável",
  "commands": {
    "trade": {
      "description": "Começa uma troca de cards com outra pessoa",
      "usage": "/trade (em resposta ao usuário, ou /trade @usuario)",
      "subs": {}
    },
    "strade": {
      "description": "Propõe a troca de um card por outro, sem abrir a mesa de troca",
      "usage": "/strade <card que você oferece> <card que você quer> (em resposta ao usuário)",
      "subs": {}
    },
    "add": {
      "description": "Põe cards na troca em andamento",
      "usage": "/add <nome ou ID do card> [ID2 ID3 ...] (ID:2 põe 2 cópias)",
      "subs": {}
    },
    "remove": {
      "description": "Tira cards da troca em andamento",
      "usage": "/remove <nome ou ID do card> [ID2 ID3 ...] (ID:2 tira 2 cópias)",
      "subs": {}
    },
    "doar": {
      "description": "Doa cards para outra pessoa",
      "usage": "/doar <ID ou nome do usuário> <id ou nome do card> [id2 id3 ...] (ID:15 doa 15 cópias; * doa tudo; também funciona em resposta ao usuário)",
      "subs": {}
    },
    "doarclc": {
      "description": "Doa todos os cards que você tem de uma coleção",
      "usage": "/doarclc <ID ou nome do usuário> <nome ou ID da coleção> (ou em resposta ao usuário)",
      "subs": {}
    },
    "troco": {
      "description": "Marca cards como trocáveis. Sozinho, lista os que você já marcou",
      "usage": "/troco [id ou nome do card] [id2 id3 ...]",
      "subs": {}
    },
    "naotroco": {
      "description": "Marca cards como não trocáveis. Sozinho, lista os que você já marcou",
      "usage": "/naotroco [id ou nome do card] [id2 id3 ...]",
      "subs": {}
    },
    "trococat": {
      "description": "Marca todos os cards que você tem de uma coleção como trocáveis",
      "usage": "/trococat <id ou nome da coleção>",
      "subs": {}
    },
    "naotrococat": {
      "description": "Marca todos os cards que você tem de uma coleção como não trocáveis",
      "usage": "/naotrococat <id ou nome da coleção>",
      "subs": {}
    },
    "autotroca": {
      "description": "Escolhe se os cards novos já chegam como trocáveis",
      "usage": "/autotroca",
      "subs": {}
    }
  }
} as const
