// written by bun run i18n:build, edit texts/site/landing.pkl instead
export default {
  "description": "A Telegram bot for drawing, collecting and trading cards.",
  "hero": {
    "heading": "Pull the lever.",
    "text": "Giraê is a card-collecting bot on Telegram. There are over 26,000 cards, and one of them is a parrot puppet from Brazilian morning TV. She's still learning English, so some commands answer in Portuguese.",
    "button": "Play on Telegram"
  },
  "machine": {
    "pull": "Pull the lever and draw a card",
    "card": "Card: {name}",
    "copies": "You've drawn {count}",
    "rarities": {
      "Comum": "common",
      "Raro": "rare",
      "Lendário": "legendary"
    }
  },
  "cardsOf": "Pull cards of",
  "topics": [
    {
      "label": "dinosaurs",
      "word": "dinosaurs,",
      "note": "52 dinosaurs. The velociraptor is legendary."
    },
    {
      "label": "drag queens",
      "word": "drag queens,",
      "note": "217 cards from RuPaul's Drag Race."
    },
    {
      "label": "capacitors",
      "word": "capacitors,",
      "note": "48 electronic components, battery included."
    },
    {
      "label": "Saci",
      "word": "Saci,",
      "note": "26 cards of Brazilian folklore. Saci has one leg and hides your things."
    },
    {
      "label": "Monster",
      "word": "Monster,",
      "note": "25 Monster flavors. Mango Loco is legendary."
    },
    {
      "label": "brainrot",
      "word": "brainrot",
      "note": "51 brainrot cards. The one on the end is Frigo Camelo."
    },
    {
      "label": "Vasco",
      "word": "and Vasco.",
      "note": "The football score in cards: Vasco 33, Flamengo 29, Palmeiras 29."
    }
  ],
  "captivity": {
    "heading": "Collect 5 Zé Gotinhas.",
    "how": "Five copies of a legendary card open a cativeiro, where you can swap the photo for a video. Rare cards take 15 and common ones take 30.",
    "hamlets": "Zé is Brazil's vaccine mascot. Someone out there has over a thousand Hamlets.",
    "play": "Play the Zé Gotinha video",
    "pause": "Pause the Zé Gotinha video"
  },
  "trade": {
    "heading": "I'll give 3 for Amy.",
    "picture": "Giraê's trade screen: three cards on one side, Amy Winehouse on the other",
    "how": "Each of you puts up to three cards on the table. Nothing changes hands until you both confirm."
  },
  "profile": {
    "heading": "Dress up your profile.",
    "how": "Pick the color, the background, the sticker and your favorite card. Add a song and the profile becomes a video that plays it.",
    "pictures": [
      "Black profile of the person who made the bot, with Amy Winehouse as the favorite card and a song playing",
      "Orange profile",
      "Blue profile",
      "Purple profile",
      "Pink profile"
    ]
  },
  "end": {
    "heading": "Take a spin.",
    "text": "So far people have drawn over 2.8 million times, made 117,000 trades and spent 14 million coins at auctions. Your turn.",
    "button": "Open Giraê",
    "links": "Links",
    "channel": "Telegram channel",
    "source": "Source code",
    "privacy": "Privacy"
  },
  "bus": {
    "start": "Let the bus go",
    "stop": "Stop the bus",
    "shuffle": "Swap the bus passengers"
  }
} as const
