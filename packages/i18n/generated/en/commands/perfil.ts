// written by bun run i18n:build, edit texts/commands/perfil.pkl instead
export default {
  "title": "Profile",
  "description": "customize your profile and see the rankings",
  "commands": {
    "profile": {
      "description": "Shows your profile or someone else's",
      "usage": "/profile [@user]",
      "subs": {
        "edit": "Shows how to edit your profile",
        "emo": "Turns your profile's emojis on or off",
        "album": "Shows your favorite album's cover instead of the sticker",
        "privacidade": "Turns private mode on or off"
      }
    },
    "bio": {
      "description": "Sets your profile's bio",
      "usage": "/bio <text>",
      "subs": {}
    },
    "favcard": {
      "description": "Sets your favorite card",
      "usage": "/favcard <card name or ID>",
      "subs": {}
    },
    "favcolor": {
      "description": "Sets your profile's favorite color",
      "usage": "/favcolor <#hex>",
      "subs": {}
    },
    "favalbum": {
      "description": "Sets your favorite album",
      "usage": "/favalbum <album name or ID>",
      "subs": {}
    },
    "favsingle": {
      "description": "Sets your favorite single",
      "usage": "/favsingle <single name or ID>",
      "subs": {}
    },
    "rep": {
      "description": "Gives someone 1 reputation point, once a day",
      "usage": "/rep @user (or as a reply to the person)",
      "subs": {}
    },
    "rank": {
      "description": "Shows Giraê's rankings",
      "usage": "/rank <rep|dinheiro|cards|cativeiros|maiscat>",
      "subs": {
        "rep": "Reputation ranking",
        "dinheiro": "Coins ranking",
        "cards": "Cards ranking",
        "cativeiros": "Ranking of the most repeated cards",
        "maiscat": "Ranking of who has the most cativeiros"
      }
    },
    "privacy": {
      "description": "Turns private mode on or off. It hides your profile, cards and wish list",
      "usage": "/privacy",
      "subs": {}
    }
  }
} as const
