// written by bun run i18n:build, edit texts/guide/trade.pkl instead
export default {
  "title": "Trading",
  "before": [
    "In the group, reply to one of the other person's messages with /trade."
  ],
  "steps": [
    "Once the invite is accepted, you both press 💱 Iniciar troca. It opens each person's own chat with Giraê.",
    "There, send /add with a card's name or ID, or /remove to take it back. Each side can offer up to {tradeLimit} cards, and the trade's picture updates for both of you.",
    "When you like the offer, press 🤝 Estou pronto (I'm ready).",
    "When you're both ready, go back to the group and press ✅ Finalizar troca. The cards change hands on the second click."
  ],
  "tabs": [],
  "after": [
    "Copies count toward the limit: `/add 13675:2` puts down two of the same card and leaves room for one more. A trade expires after {tradeMinutes} minutes. To drop out sooner, send /clear.",
    "For a straight one-for-one swap, /strade skips the table and only needs one click from the other person. To give a card away, use /doar."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/trade",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "Léo, você quer trocar cartas com Bia?\n\nBia, você ainda pode cancelar clicando em recusar!",
        "buttons": [
          "✅ Aceitar",
          "❌ Recusar"
        ]
      }
    ],
    "meaning": "She asks Léo about a trade with Bia. Only Léo can accept (✅), but either of them can call it off (❌)."
  }
} as const
