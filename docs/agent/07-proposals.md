# Proposing a feature

Before building anything players will see, show it. The maintainer approves
pictures of the finished thing, not a description of it. Every proposal has
the same two pictures, in the same layout, made with
`docs/agent/mockups/kit.ts`:

1. **The Mini App**, if the feature changes it: one phone per screen,
   numbered, in the order a player goes through them. Each has a title and
   one line saying what matters there.
2. **The commands**, in chat: one block per thing a player can do, with the
   message they send and the bot's exact reply.

Leave out the picture of whatever doesn't change, and say that it doesn't.

## Making the pictures

Run the example first and look at both pictures:

```bash
bun docs/agent/mockups/example.ts
```

Then write a script like it, importing from `kit.ts`. Keep the script out of
git. `save(name, body, width)` writes `<name>.html` and `<name>.png` to
`docs/superpowers/mockups/`, which git ignores. Use a width of 1720 for
phones (four across) and 1560 for chat (three columns). It needs Chrome; set
`CHROME_PATH` if it isn't in the macOS default place. If a feature needs a
piece the kit doesn't have, add it to the kit so the next proposal has it too.

## What has to be in them

**Screens.** Where the feature lives and how a player gets there, the empty
or creating state, the main state, picking or searching, editing, and
deleting. If it works for both cards and the Discoteca, show one screen of
each. Only draw what Konsta and the existing components can do.

**Commands.** Every subcommand, and for each one:

- the reply when it works, with one item and with several;
- every refusal: not found, invalid name, limit reached, already done,
  someone else's, private profile;
- the empty state, with how to start;
- the question before anything permanent, its buttons, and the reply after.

**Real content.** Use real cards and albums from a database copy, and real
pictures from the local generator when the reply has one. Grey boxes and
"Card 1" hide the problems the mock is there to find: long names, square
covers next to tall cards, captions that don't fit. Check that the example
data agrees with itself across screens (same IDs, counts and owners).

**Final text.** Write the replies as they will ship, following "The bot's
writing style" in `03-commands.md`. `bot()` reads the bot's own markdown, so
the approved text can go into the `.pkl` files unchanged.

## Presenting it

Look at the pictures yourself before sending them. In the message, give:

- the full path of each picture;
- a table with each command and its reply;
- any decision that drawing it forced and that nobody approved yet;
- which parts of the example data are made up;
- one question at the end asking for approval.

Don't start building until the answer is yes. If the build ends up different
from the picture, say so.
