// written by bun run i18n:build, edit texts/commands/disco.pkl instead
export default {
  "title": "Discoteca",
  "description": "colecione e troque álbuns e singles",
  "commands": {
    "disco": {
      "description": "Mostra sua discoteca, ou busca um artista específico",
      "usage": "/disco [artista]",
      "subs": {}
    },
    "albuns": {
      "description": "Mostra os álbuns da discoteca, ou busca um álbum específico",
      "usage": "/albuns [busca]",
      "subs": {}
    },
    "singles": {
      "description": "Mostra os singles da discoteca, ou busca um single específico",
      "usage": "/singles [busca]",
      "subs": {}
    },
    "generos": {
      "description": "Mostra os gêneros da discoteca, ou os álbuns/singles de um gênero",
      "usage": "/generos [gênero]",
      "subs": {}
    },
    "wishdisco": {
      "description": "Mostra ou edita sua lista de desejos da discoteca",
      "usage": "/wishdisco [id ou nome do álbum/single]",
      "subs": {}
    },
    "tradedisco": {
      "description": "Começa uma troca de álbuns e singles com outra pessoa",
      "usage": "/tradedisco (em resposta ao usuário, ou /tradedisco @usuario)",
      "subs": {}
    },
    "stradedisco": {
      "description": "Propõe a troca de um álbum ou single por outro, sem abrir a mesa de troca",
      "usage": "/stradedisco <item que você oferece> <item que você quer> (em resposta ao usuário)",
      "subs": {}
    },
    "adddisco": {
      "description": "Põe álbuns e singles na troca em andamento",
      "usage": "/adddisco <nome ou ID> [ID2 ID3 ...] (ID:2 põe 2 cópias)",
      "subs": {}
    },
    "removedisco": {
      "description": "Tira álbuns e singles da troca em andamento",
      "usage": "/removedisco <nome ou ID> [ID2 ID3 ...] (ID:2 tira 2 cópias)",
      "subs": {}
    },
    "doardisco": {
      "description": "Doa álbuns e singles para outra pessoa",
      "usage": "/doardisco <ID ou nome do usuário> <id ou nome do item> [id2 id3 ...] (ID:15 doa 15 cópias; * doa tudo; também funciona em resposta ao usuário)",
      "subs": {}
    },
    "doarclcdisco": {
      "description": "Doa todos os álbuns e singles que você tem de um artista",
      "usage": "/doarclcdisco <ID ou nome do usuário> <nome ou ID do artista> (ou em resposta ao usuário)",
      "subs": {}
    },
    "trocodisco": {
      "description": "Marca álbuns e singles como trocáveis",
      "usage": "/trocodisco <id ou nome> [id2 id3 ...]",
      "subs": {}
    },
    "naotrocodisco": {
      "description": "Marca álbuns e singles como não trocáveis",
      "usage": "/naotrocodisco <id ou nome> [id2 id3 ...]",
      "subs": {}
    },
    "venderdisco": {
      "description": "Vende álbuns e singles por moedas",
      "usage": "/venderdisco <ID> [ID2] [ID3] ... (ID:15 vende 15 cópias)",
      "subs": {}
    }
  }
} as const
