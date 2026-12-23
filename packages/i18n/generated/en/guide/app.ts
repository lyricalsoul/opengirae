// written by bun run i18n:build, edit texts/guide/app.pkl instead
export default {
  "title": "Using the web app",
  "before": [
    "The web app opens inside Telegram, with nothing to install. It beats the chat for browsing your whole collection or handling many cards at once. It's in Portuguese for now. Each tab has a command that opens it."
  ],
  "steps": [],
  "tabs": [
    {
      "command": "cards",
      "name": "Cards",
      "text": "Your collection and your wish list. Tap a card to make it your favorite, mark it as tradeable or discard it. Selecionar lets you discard several at once."
    },
    {
      "command": "cols",
      "name": "Coleções (collections)",
      "text": "How far along you are in each collection. Próximas shows the ones you're closest to finishing."
    },
    {
      "command": "loja",
      "name": "Loja (store)",
      "text": "Extra draws, wallpapers, stickers and 6 legendary cards that change every 6 hours."
    },
    {
      "command": "leilao",
      "name": "Leilão (auctions)",
      "text": "The open auctions, with the clock running. You can bid right there and keep an eye on your own."
    },
    {
      "command": "inv",
      "name": "Inventário (inventory)",
      "text": "What you bought in the store. Change your wallpaper, sticker, color, bio, album and song, and preview the profile before saving."
    }
  ],
  "after": []
} as const
