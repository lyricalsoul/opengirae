// written by bun run i18n:build, edit texts/replies/cativeiro.pkl instead
export default {
  "none": "😊 You don't have enough copies of any card for a cativeiro yet. Use /girar or trade cards in @grupogirae!",
  "of": "**{name}**'s cativeiros",
  "active": {
    "one": "`{count}` active cativeiro.",
    "other": "`{count}` active cativeiros."
  },
  "useUpload": "Use `/upload ID`.",
  "notEligible": "😅 You don't have enough copies of that card for a cativeiro yet. Use /cativeiros to see which ones are ready.",
  "howToUpload": "📌 Reply to a photo or video of up to 20 MB with `/upload ID` to customize your card!\n\n🎥 Videos have to be 9:16 or 3:4.\n🖼️ Photos have to be 3:4.\n\n✨ To customize your card with an emoji, use `/emojicard ID emoji`.",
  "tooBig": "😔 That file is over 20 MB and I can't take it... Could you compress it or send a lighter version?",
  "noMedia": "😔 I couldn't find a video or photo. Reply to the message that has it and try again!",
  "received": "📮 We got your submission for the card {card}! We're processing it, and our team will review it as soon as possible.",
  "approved": "🎉 Congratulations! Your card {card} is now customized!",
  "rejected": "😔 Hmm, your submission for the card {card} wasn't in a format we can accept.\n\nTake a look at the sizes listed in /upload and try again!",
  "emoji": {
    "rarity": "😅 The bot already uses that emoji to show how rare a card is. Pick another one!",
    "lostCopies": "😔 You no longer have enough copies of that card to customize it. Check with /cativeiros!",
    "done": "✨ All done! Your card now shows up as {card}.",
    "notOwned": "😅 You don't have that card.",
    "removed": "🧹 All done! I removed the custom emoji from {card}."
  }
} as const
