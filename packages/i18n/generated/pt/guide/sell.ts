// written by bun run i18n:build, edit texts/guide/sell.pkl instead
export default {
  "title": "Vender em leilão",
  "before": [
    "Marque o card como trocável com /troco e mande `/leilao criar` com o nome ou o ID dele. A Giraê mostra o preço e pede para você confirmar."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "O leilão dura {auctionMinutes} minutos e a Giraê guarda o card até o fim. Se ninguém der lance, ele volta para você sem custo, e dá para leiloar de novo depois de {relistMinutes} minutos.",
    "Você pode abrir {auctionsPerDay} leilões por dia. Para desistir de um, `/leilao cancelar` devolve o card a você e as moedas a quem deu lance."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/leilao criar louro josé",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "📣 **ATENÇÃO!**\nEstá prestes a iniciar o leilão de 🥇. **Louro José**!\n\n💵 **Lance inicial**: 30000 moedas\n🚀 **Teto**: 90000 moedas\n\n🏷️ Quando vender, é cobrada uma taxa de **10%** sobre o valor recebido.\n\n⚠️ _A sua carta ficará bloqueada até o leilão terminar._",
        "buttons": [
          "✅ Confirmar",
          "❌ Cancelar"
        ]
      }
    ],
    "meaning": "O lance inicial depende da raridade. O teto é {capTimes} vezes esse valor, e quem der o teto leva na hora."
  }
} as const
