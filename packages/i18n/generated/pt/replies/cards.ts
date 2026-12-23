// written by bun run i18n:build, edit texts/replies/cards.pkl instead
export default {
  "addToTrade": "➕ Trocar este card",
  "removeFromTrade": "➖ Retirar este card da troca",
  "notFound": "Não encontrei esse card.",
  "about": "Informações de {name}",
  "owners": {
    "one": "{count} pessoa com este card",
    "other": "{count} pessoas com este card"
  },
  "drawn": {
    "one": "{count} vez girado",
    "other": "{count} vezes girado"
  },
  "cardsOf": "Cards de **{name}**",
  "total": "`{count}` cards no total.",
  "onlyFrom": "🔎 Mostrando apenas cards de **{category}** (`{count}` resultados)",
  "none": "Você ainda não tem nenhum card. 😔",
  "link": {
    "yours": "Veja seus cards aqui",
    "theirs": "Veja os cards de {name} aqui",
    "progress": "Veja seu progresso aqui",
    "neverUsed": "Esse usuário nunca usou a bot!",
    "private": "Esse usuário tem o modo de privacidade ativo e não é possível ver os cards dele. 🔒"
  },
  "duplicates": {
    "of": "Cards duplicados de **{name}**",
    "count": {
      "one": "`{count}` card duplicado.",
      "other": "`{count}` cards duplicados."
    },
    "none": "_Você não tem cards duplicados._",
    "howTo": "Use `/troco id ou nome` para trocar um deles."
  },
  "category": {
    "pick": "Escolha uma categoria:",
    "none": "_Nenhuma subcategoria._",
    "total": "`{count}` subcategorias no total.",
    "howTo": "Para ver uma dessas subcategorias, use `/clc id`."
  }
} as const
