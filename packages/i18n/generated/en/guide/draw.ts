// written by bun run i18n:build, edit texts/guide/draw.pkl instead
export default {
  "title": "Drawing cards",
  "before": [
    "Send /girar, pick a category, then pick one of the collections she offers. The card that comes out is yours.",
    "Everyone starts with {drawLimit} draws and gets {drawsPerHour} back every hour. You spend one when you pick a category."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Common cards have a 🥉, rare ones a 🥈 and legendary ones a 🥇. About 5 in every 130 draws are legendary."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/girar",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "🎲 Hi, **Bia**! Welcome back. Ready to draw?\n🎨 You have **24** of **24** draws left.\n\n🕹 Pick a category:",
        "buttons": [
          "🎸 Música",
          "📺 TV",
          "👾 Jogos",
          "🧳 Variedades"
        ]
      },
      {
        "from": "bot",
        "text": "🎰 Congratulations, you won and get to keep:\n\n🥇 `13675`. **Louro José**\n🧳 _Mascotes_",
        "buttons": []
      }
    ],
    "meaning": "Category and card names stay in Portuguese: these are music, TV, games and a bit of everything. The number is the card's ID, which works in place of the name in any command."
  }
} as const
