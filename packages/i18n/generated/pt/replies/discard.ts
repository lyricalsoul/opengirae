// written by bun run i18n:build, edit texts/replies/discard.pkl instead
export default {
  "invalidId": "`{id}` não é um ID de card válido. Nenhum card foi removido.",
  "notEnough": "Você não possui esses cards em quantidade suficiente.",
  "ask": {
    "one": "🗑 Descartar este card?",
    "other": "🗑 Descartar {count} cards?"
  },
  "askCollection": {
    "one": "🗑 Descartar toda a sua coleção **{name}** (**{count}** card)?",
    "other": "🗑 Descartar toda a sua coleção **{name}** (**{count}** cards)?"
  },
  "reward": "Você receberá **{coins}** moedas. Essa ação não pode ser desfeita.",
  "cancelled": "❌ Descarte cancelado.",
  "changed": "Você não possui mais o card `{id}` em quantidade suficiente. Nenhum card foi removido. Tente novamente.",
  "done": {
    "one": "🗑 Card descartado. Você recebeu **{coins}** moedas.",
    "other": "🗑 {count} cards descartados. Você recebeu **{coins}** moedas."
  },
  "emptyCollection": "Você não tem nenhum card da coleção **{name}** para descartar.",
  "collectionDone": {
    "one": "🗑 Coleção **{name}** descartada (**{count}** card). Você recebeu **{coins}** moedas.",
    "other": "🗑 Coleção **{name}** descartada (**{count}** cards). Você recebeu **{coins}** moedas."
  }
} as const
