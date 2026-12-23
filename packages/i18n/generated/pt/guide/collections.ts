// written by bun run i18n:build, edit texts/guide/collections.pkl instead
export default {
  "title": "Completar uma coleção",
  "before": [
    "Mande /clc com o nome ou o ID de uma coleção para ver os cards dela e quais você já tem."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Marque as coleções que você quer fechar com /quero. Depois, `/girarauto *` gasta todos os seus giros nas categorias delas e escolhe uma das marcadas sempre que ela for sorteada."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/clc bt21",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "🧳 `771`. **BT21**\n🎲 **8** cards no total, `5` na sua coleção.\n📊 Coleção 63% completa\n\n🥇 `6784`. **Tata** 🧳\n🥇 `6785`. **Cooky** `2x`\n🥈 `6780`. **Koya** `1x`\n🥈 `6782`. **RJ** 🧳\n🥈 `6783`. **Chimmy** `1x`\n🥉 `6776`. **Mang** `3x`\n🥉 `6777`. **Van** 🧳\n🥉 `6778`. **Shooky** `1x`\n\n👀 Para ver um desses cards, use `/card id`.",
        "buttons": [
          "☀",
          "🌙",
          "🥉",
          "🥈",
          "🥇",
          "🔁"
        ]
      }
    ],
    "meaning": "No fim de cada linha está o número de cópias que você tem. A 🧳 marca os que faltam, e o botão 🌙 mostra só eles."
  }
} as const
