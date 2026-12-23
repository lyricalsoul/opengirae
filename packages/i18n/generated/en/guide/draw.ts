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
        "text": "🎲 Olá, **Bia**! Bem-vindo de volta. Pronto para girar?\n🎨 Você tem **24** de **24** giros restantes.\n\n🕹 Escolha uma categoria:",
        "buttons": [
          "🎸 Música",
          "📺 TV",
          "👾 Jogos",
          "🧳 Variedades"
        ]
      },
      {
        "from": "bot",
        "text": "🎰 Parabéns, você ganhou e vai levar:\n\n🥇 `13675`. **Louro José**\n🧳 _Mascotes_",
        "buttons": []
      }
    ],
    "meaning": "She says how many draws you have left and asks for a category: music, TV, games or a bit of everything. Then she names the card you won. The number is its ID, which works in place of the name in any command."
  }
} as const
