// written by bun run i18n:build, edit texts/guide/wish.pkl instead
export default {
  "title": "Making a wish list",
  "before": [
    "Send /wish with the name or ID of a card you want. If you're missing a lot of a collection, /wishfaltanteclc adds all of it at once.",
    "To see if a trade is worth proposing, reply to someone with /compare. She lists what you have that they want, and the other way around."
  ],
  "steps": [],
  "tabs": [],
  "after": [
    "Only cards marked as tradeable show up there. Mark yours with /troco, or use /autotroca so new ones arrive already marked."
  ],
  "chat": {
    "messages": [
      {
        "from": "player",
        "text": "/compare",
        "buttons": []
      },
      {
        "from": "bot",
        "text": "🔍 Comparando listas de desejos\n\n🎁 Você tem `1` que Léo quer:\n\n🥇 `6785`. **Cooky** `2x`\n\n🎁 Léo tem `1` que você quer:\n\n🥇 `6784`. **Tata** `1x`",
        "buttons": []
      }
    ],
    "meaning": "You have a card Léo wants (Cooky, 2 copies) and Léo has one you want (Tata). Time to propose a trade."
  }
} as const
