// written by bun run i18n:build, edit texts/guide/collections.pkl instead
export default {
  "title": "Completing a collection",
  "before": [
    "Send /clc with a collection's name or ID to see its cards and which ones you have."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Mark the collections you want to finish with /quero. Then `/girarauto *` spends all your draws in their categories, and picks a marked collection whenever one comes up."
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
    "meaning": "This collection has 8 cards and you own 5. Each line ends with how many copies you have, or a 🧳 if you're missing the card. The 🌙 button shows only the missing ones."
  }
} as const
