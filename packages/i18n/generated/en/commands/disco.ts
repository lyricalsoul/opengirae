// written by bun run i18n:build, edit texts/commands/disco.pkl instead
export default {
  "title": "Record store",
  "description": "collect and trade albums and singles",
  "commands": {
    "disco": {
      "description": "Shows your records, or searches for an artist",
      "usage": "/disco [artist]",
      "subs": {}
    },
    "albuns": {
      "description": "Shows the albums, or searches for one",
      "usage": "/albuns [search]",
      "subs": {}
    },
    "singles": {
      "description": "Shows the singles, or searches for one",
      "usage": "/singles [search]",
      "subs": {}
    },
    "generos": {
      "description": "Shows the genres, or the albums and singles of one genre",
      "usage": "/generos [genre]",
      "subs": {}
    },
    "wishdisco": {
      "description": "Shows or edits your wish list of albums and singles",
      "usage": "/wishdisco [album or single ID or name]",
      "subs": {}
    },
    "tradedisco": {
      "description": "Starts a trade of albums and singles with someone",
      "usage": "/tradedisco (as a reply to the person, or /tradedisco @user)",
      "subs": {}
    },
    "stradedisco": {
      "description": "Offers one album or single for another, without opening a trade",
      "usage": "/stradedisco <item you offer> <item you want> (as a reply to the person)",
      "subs": {}
    },
    "adddisco": {
      "description": "Adds albums and singles to the current trade",
      "usage": "/adddisco <name or ID> [ID2 ID3 ...] (ID:2 adds 2 copies)",
      "subs": {}
    },
    "removedisco": {
      "description": "Takes albums and singles out of the current trade",
      "usage": "/removedisco <name or ID> [ID2 ID3 ...] (ID:2 takes out 2 copies)",
      "subs": {}
    },
    "doardisco": {
      "description": "Gives albums and singles to someone else",
      "usage": "/doardisco <user ID or name> <item ID or name> [id2 id3 ...] (ID:15 gives 15 copies; * gives everything; also works as a reply to the person)",
      "subs": {}
    },
    "doarclcdisco": {
      "description": "Gives away every album and single you have by an artist",
      "usage": "/doarclcdisco <user ID or name> <artist name or ID> (or as a reply to the person)",
      "subs": {}
    },
    "trocodisco": {
      "description": "Marks albums and singles as up for trade",
      "usage": "/trocodisco <ID or name> [id2 id3 ...]",
      "subs": {}
    },
    "naotrocodisco": {
      "description": "Marks albums and singles as not for trade",
      "usage": "/naotrocodisco <ID or name> [id2 id3 ...]",
      "subs": {}
    },
    "venderdisco": {
      "description": "Sells albums and singles for coins",
      "usage": "/venderdisco <ID> [ID2] [ID3] ... (ID:15 sells 15 copies)",
      "subs": {}
    }
  }
} as const
