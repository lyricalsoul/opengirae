// written by bun run i18n:build, edit texts/guide/draw.pkl instead
export default {
  "title": "Girar",
  "before": [
    "Mande /girar, escolha uma categoria e depois uma das coleções que ela sortear. O card que sair é seu.",
    "Todo mundo começa com {drawLimit} giros e recupera {drawsPerHour} por hora. O giro é gasto na hora em que você escolhe a categoria."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Card comum tem 🥉, raro tem 🥈 e lendário tem 🥇. De cada 130 giros, uns 5 dão lendário."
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
    "meaning": "O número é o ID do card. Ele serve no lugar do nome em qualquer comando."
  }
} as const
