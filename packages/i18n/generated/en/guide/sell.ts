// written by bun run i18n:build, edit texts/guide/sell.pkl instead
export default {
  "title": "Selling at auction",
  "before": [
    "Mark the card as tradeable with /troco, then send `/leilao criar` with its name or ID. Giraê shows the price and asks you to confirm."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "An auction lasts {auctionMinutes} minutes and Giraê holds the card until it ends. If nobody bids, you get it back for free and can list it again after {relistMinutes} minutes.",
    "You can open {auctionsPerDay} auctions a day. To call one off, `/leilao cancelar` returns the card to you and the coins to the top bidder."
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
    "meaning": "The starting bid (lance inicial) depends on the rarity. The cap (teto) is {capTimes} times that, and whoever bids it wins on the spot. Giraê keeps 10% of the sale."
  }
} as const
