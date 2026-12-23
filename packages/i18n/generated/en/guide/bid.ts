// written by bun run i18n:build, edit texts/guide/bid.pkl instead
export default {
  "title": "Bidding",
  "before": [
    "Send /leilao to open the list of auctions. In the chat, `/leilao lance 412` places the lowest possible bid on auction 412, and `/leilao lance 412 45000` bids the amount you choose.",
    "The coins leave your balance when you bid. If someone outbids you, they come back and Giraê tells you."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "A bid in the last {lastMinutes} minutes adds {extraMinutes} more to the clock, and in that final stretch each bid has to go up by more.",
    "Send `/leilao wish` with a card's name and Giraê messages you when someone puts it up."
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
    "meaning": "Your bid of 31,000 was beaten and the top bid is now 32,500. The first button shows the auction and the second offers the lowest bid that puts you back on top."
  }
} as const
