// written by bun run i18n:build, edit texts/guide/wish.pkl instead
export default {
  "title": "Fazer a lista de desejos",
  "before": [
    "Mande /wish com o nome ou o ID de um card que você quer. Se falta muita coisa de uma coleção, /wishfaltanteclc põe tudo na lista de uma vez.",
    "Para saber se vale propor uma troca, responda a alguém com /compare. Ela mostra o que você tem que a pessoa quer, e o contrário."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Só aparecem ali os cards marcados como trocáveis. Marque os seus com /troco, ou use /autotroca para os novos já chegarem marcados."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/compare",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "🔍 Comparando listas de desejos\n\n🎁 Você tem `1` que Léo quer:\n\n🥇 `6785`. **Cooky** `2x`\n\n🎁 Léo tem `1` que você quer:\n\n🥇 `6784`. **Tata** `1x`",
        "buttons": []
      }
    ],
    "meaning": "Aqui vale propor a troca: você tem um Cooky sobrando e Léo tem o Tata."
  }
} as const
