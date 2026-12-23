// written by bun run i18n:build, edit texts/guide/bid.pkl instead
export default {
  "title": "Dar lance",
  "before": [
    "Mande /leilao para abrir a lista de leilões. No chat, `/leilao lance 412` dá o lance mínimo no leilão 412, e `/leilao lance 412 45000` dá o valor que você quiser.",
    "As moedas saem da sua conta na hora do lance. Se alguém passar você, elas voltam e a Giraê avisa."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Um lance nos últimos {lastMinutes} minutos dá mais {extraMinutes} ao leilão. Nesse fim, o aumento mínimo entre um lance e outro é maior.",
    "Mande `/leilao wish` com o nome de um card e a Giraê avisa quando alguém puser ele em leilão."
  ],
  "chat": {
    "messages": [
      {
        "from": "bot",
        "text": "⚠️ **Lance Superado!**\n\n🔨 Seu lance de **31000 moedas** no leilão `412` (🥇 **Louro José**) foi ultrapassado.\n\n📈 **Lance atual:** **32500 moedas**",
        "buttons": [
          "👀 Ver leilão",
          "💰 Dar lance"
        ]
      }
    ],
    "meaning": "Dar lance oferece o valor mínimo para você voltar à frente."
  }
} as const
