# Writing commands

## Anatomy

```
packages/commandeer/commands/<category>/<name>.ts
```

- **The top-level folder is the command's category** (`cards`, `vanity`,
  `users`, `admin`, `main`, `misc`, `discoteca`) — recorded by the loader,
  but still just organizational, the same as the old filename suffix was.
  Nest further folders underneath purely for your own organization (e.g.
  `cards/viewers/cts.ts`) — `Loadable.importAll`
  (`packages/commandeer/loaders/base.ts`) recurses through arbitrary depth
  and only the first path segment (the category) means anything to the
  loader. `<name>` (the filename minus `.ts`) becomes the registered command
  name. See `packages/commandeer/loaders/commands.ts`.
- Every command file `export default class X extends Command` (from
  `@girae/common/commands`), with:
  ```ts
  static override info = {
    name: 'wish',
    ...commandText('wish'),                // description and usage, see Command texts below
    aliases: ['wishlist', 'wl'],           // optional
    useWorkflow: true,                     // optional, see 04-dbos.md
    guards: ['isAdmin'],                   // optional, see Guards below
  }
  static override async execute(ctx: IncomingCommand, args?) { ... }
  ```
- **Texts**: a public command's `description` and `usage` never go in the command file. See
  "Command texts, in every language" below.
- **Copies of a card**: a command that takes them accepts `23137:15` or a repeated id. Read them with
  `resolveIdQuantities` (`services/commandArguments.ts`), which also handles a single name, or
  `parseIdQuantities` when names aren't allowed; `splitByOwned` separates what the user has enough of.
  `/add`, `/remove`, `/adddisco` and `/removedisco` are one function, `services/trade/offerCommand.ts`.
- **Guards**: declared per-command via `info.guards` (an array of guard
  names, e.g. `guards: ['isAdmin']`) — no field, or an empty array, means
  public, and an unknown name denies everyone. `packages/commandeer/services/guards.ts` holds the actual guard
  functions; `isAdmin` and `isSpecial` (checks `users.specialUser`) are
  registered there, and an unregistered guard name denies the command and logs an error. Add a
  new guard function there, not per-command. Note: `isAdmin` also
  auto-passes for one hardcoded staff group chat ID — check the guard's
  source before assuming every admin
  command requires `users.isAdmin`. **A failed guard never replies** —
  `services/commands.ts` just returns — which is exactly what a command that
  must not reveal its own existence to unauthorized users wants: a
  non-passing user gets no response at all, indistinguishable from a
  typo'd command name. `/doar` is public (no guard) — donations aren't
  gated to special users. **`staffGroupOnly`** is the stricter sibling of
  `isAdmin`: it checks the same hardcoded chat id but, unlike `isAdmin`,
  never falls back to the `users.isAdmin` flag — a real admin typing from a
  DM or any other chat does not pass. Reach for it (usually combined with
  `isAdmin` in the same `guards` array, though `staffGroupOnly` alone already
  implies it today) for a command whose blast radius is too high to trust
  from anywhere but the physical staff room — `/dar`/`/tirar` (mint/confiscate
  coins, giros, or cards for a user) are why it exists. A command with more
  than one branch can also call a guard function directly (`guards.staffGroupOnly(ctx)`,
  imported from `services/guards.ts`) to gate just *one* branch more tightly
  than `info.guards` gates the command as a whole — `/unlink`'s "antes da
  atualização" mode does this, since its sibling "depois da atualização" mode
  stays usable from anywhere under plain `isAdmin` (see
  `docs/agent/06-prod-operations.md`'s account-merge section for why that one
  branch specifically needs the stricter check).
- **Aliases**: pick names that read naturally in Portuguese first (this bot's
  primary audience), with an English alias where it helps (`/wish` /
  `/wishlist`). Don't be shy about silly/casual aliases either — `/girar`'s
  alias list includes `mirar`, `sentar`, `gozar` alongside the sensible
  `rodar`/`draw`. Match the existing tone rather than defaulting to
  corporate-sounding names.
- **Subcommands**: `@Subcommand({ name, description, aliases?, isWorkflow? })`
  on a static method (see `users/profile.ts`'s `emo`/`edit`/`privacidade`).
  Dispatch strips the subcommand name from `ctx.args` before calling the
  handler. `@CommandArgument` stacks on a `@Subcommand` method exactly like
  it does on `execute`. Names are matched exactly, so a name people may type
  with an accent needs both spellings (`album` with the alias `álbum`).
  **Discord hides the command itself once it has subcommands**: set
  `discordEntrypointName` in `info` (`/procurase ver`) so `execute` stays
  reachable there, or give the command an optional choice in `fieldsOf`
  (`services/discordCommands.ts`), like `/girar`.
- **A command that reads `ctx.args` itself** has no field on Discord until you add it to
  `TYPED_FIELDS` in the same file. One that works on whoever is replied to goes in `TAKE_PERSON`,
  and one that needs a photo or video in `TAKE_FILE`.

## Command texts, in every language

The description, usage and subcommand descriptions of every public command are in
`packages/i18n/texts/commands/<category>.pkl`, in Portuguese and English. `/help`, the Discord command list
and the website's `/commands` page all read them from there.

**1. Add the entry**, inside `commands` of the category it belongs to. The order in the file is the order in
`/help`. These categories (`girar`, `cards`, `trocas`, `desejos`, `loja`, `perfil`, `disco`, `bot`) are
separate from the folders in `packages/commandeer/commands/`.

```pkl
["emojicard"] {
  description {
    pt = "Põe um emoji em um card do seu cativeiro"
    en = "Puts an emoji on a card in your cativeiro"
  }
  usage {
    pt = "/emojicard <id do card> <emoji>"
    en = "/emojicard <card ID> <emoji>"
  }
  subs {
    ["remover"] { pt = "Remove o emoji personalizado de um card"; en = "Removes the custom emoji from a card" }
  }
}
```

- `usage` is `/command <needed> [optional] (note)`. The website colors each part by those signs. Translate what
  is inside them, never the command or subcommand names. Leave `usage` out when the command takes nothing.
- `usage` is also the automatic "Uso: ..." ("Usage: ...") reply when an argument can't be read, with a button to the
  command on girae.io/commands. To send it yourself, call `replyUsage(ctx, info)`, never build that text by hand.
- A subcommand's aliases don't get entries, only its `name`.
- Descriptions have at most 100 characters, because Discord refuses longer ones.
- Write the English as a person would say it, not word for word. Game words already chosen: giro = draw,
  card = card, coleção = collection, lista de desejos = wish list, troca = trade, moedas = coins. `cativeiro` stays.

**2. Read it in the command file**, with the helpers in `packages/commandeer/services/commandText.ts`:

```ts
static override info = { name: 'emojicard', ...commandText('emojicard') }

@Subcommand({ name: 'remover', description: subText('emojicard', 'remover') })
```

An argument's description only shows on Discord, which gets every description in English, plus Portuguese for people
using Discord in it. It comes from `packages/i18n/texts/replies/options.pkl`, by the argument's name in snake case.

**3. Regenerate** what comes from the texts and the commands:

```sh
bun run i18n:build        # writes packages/i18n/generated, which git ignores
bun run commands:export   # writes website/src/lib/commands.json (names, aliases, subcommands, categories): commit it
```

After deploying, a staff member sends `/sync` to update the command lists on Telegram and Discord.

**What stops you when something is missing:**

| Mistake | Where it fails |
|---|---|
| a language missing or blank, different `{placeholders}`, a long description | `i18n:build`, pointing at the line |
| a public command or subcommand with no entry | the bot doesn't start (`assertHasText`), nor do the tests |
| an argument of a public command with no text in `options.pkl` or no field on Discord, or a command lost there | `tests/discordCommands` |
| an entry for a command that doesn't exist, or one in two categories | `tests/help` |
| `commands.json` out of date | `tests/help` |

Don't work around these with a fallback text: they exist so that no key is forgotten.

**Staff commands** (any `guards`) are exempt: write `description` and `usage` in the code, in Portuguese.

**A new category** needs its own `.pkl` file (`amends "../../types/CommandCategory.pkl"`) and a line with its
emoji in `ORDER` (`commands/main/commands.ts`).

## Replies, in every language

`ctx.locale` is the language of whoever sent the command: their `/idioma` choice (`users.language`), or what their
app reports (`linked_accounts.language`). `executeCommand` sets it. Texts are in `packages/i18n/texts/replies/`, one
small file per command or feature, with `common.pkl` for what several share.

Every public command answers in both languages. `tests/commandText/englishReplies.test.ts` fails on Portuguese left
in the file of a public command.

```pkl
// texts/replies/pix.pkl
import "../../types/Text.pkl"

tooSmall = new Text.Text { pt = "Mínimo: **{min} moedas**"; en = "Minimum: **{min} coins**" }
days = new Text.Plural { one { pt = "{count} dia"; en = "{count} day" }; other { pt = "{count} dias"; en = "{count} days" } }
```

```ts
import { fill } from '@girae/i18n'
import { repliesIn, repliesFor } from '@girae/common/replies'

const { t, num, pick } = repliesIn(ctx.locale)
await reply(ctx, fill(t.pix.tooSmall, { min: num(MIN_PIX_COINS) }))   // num: 2.000 or 2,000
fill(pick(t.daily.days, count), { count })                            // pick: one or other
```

- **Someone other than the author reads their own language:** a DM, a hook, a `@Page` or `@QuickView` (they get no ctx)
  use `await repliesFor(platform, platformId)`. `ctx.locale` is the author's even in a ctx made by `sideCtx`.
- **Staff read Portuguese**: staff commands and messages to the review group keep their text in the code. What a staff
  command sends to a *player* doesn't: use `dmUser(userId, notice, content)` and `texts/replies/notices.pkl`. The notice is what the
  site shows ("Notifications" in `02-architecture.md`), or `'saved'` if it was already saved. A test lists the files that write to a player without it. In a public
  command's file, end those lines with `// staff`, or the test takes them for a forgotten translation.
- Usage: `replyUsage(ctx, XCommand.info)`, and pass `ctx.locale` to the `resolve...ByIdOrName` helpers, or their errors come in Portuguese.
- **List filters** (`pageFilters.ts`) name what they show with `is: 'rare'`, one of the entries of `texts/replies/filters.pkl`. Pass
  the replies to `filterAdviceText` and the locale to `capLines`; without them both write Portuguese.
- Before adding a text, look in `common.pkl`: confirm and cancel buttons, page numbers and empty lists are there.
- A text kept for later (Redis, a page's cache) is in the language of whoever made it. Save the `locale` with it, as
  `bulkDrawSummary.ts` does, so the rest of the page matches.
- **Before writing one of these by hand, use the shared one:** `replyPage` (first page of a list, with its filter and
  arrow buttons) and `pageOf` (the "page 1 of 3" line), `confirmByAuthor` and `askAuthor` in `services/prompts.ts` (a
  yes/no question that is deleted, or edited into the result), `cardLabel`, `entryLabel` and `copies` in `services/labels.ts` (how a card, an album or "3x" is written), and `dmUser` in
  `services/users/dm.ts` (a DM in the reader's language).
- A number a reply shows has to open the same thing when typed back. `/disco 3` used to look only for the artist whose *card* is 3, while its
  lists showed entry and artist ids. Now it's the entry, and the card only when no entry has that id. Don't show Discoteca artist ids to players.
- Card ids and Discoteca entry ids overlap. A batch from `GachaLogic.runBulkDraws` can hold both: `entryType` is set on the entries,
  and only the rest may go to card hooks, `wantedLine` or anything else that takes a card id.
- A command that exists for cards and for the Discoteca has one body that takes an `ItemKind` (`cardItems` or
  `discotecaItems`), as in `services/sell.ts`. Give both the same text keys.
- `services/` never imports from `commands/`: the loader is still importing those, and the cycle breaks at startup.
- Say "card" and "coleção", never "carta", "personagem" or "subcategoria", and write like someone talking. A failure
  is "não foi possível", never "não deu pra"; no "com sucesso".
- An id typed by a person goes through `toId` (`services/commandArguments.ts`), never a bare `parseInt`: ids are 32-bit and
  postgres fails the whole query on a bigger one. `CommandArgumentType`s do it already.
- A command that throws, workflow or not, is logged and answered with `common.error` by `services/commands.ts`. Don't catch
  just to say that something went wrong.
- Text messages arrive without a sound. Pass `sound: true` to `reply` only for something the player asked to be told about.
- Staff commands that set an image share `updateImage` (`services/staffImage.ts`).
- Button data holds 64 bytes in Telegram, counting the handler, page and user id of a `@Page`: pass ids, not text.
- Escape values with `escapeMarkdown()` before `fill`, which doesn't. Names from the database aren't translated.

## `@CommandArgument`: declarative argument parsing

Declare the positional argument list once; resolved values arrive as a
second `args` param instead of the command re-parsing `ctx.args` itself:

```ts
import { CommandArgument, CommandArgumentType } from '@girae/common/commands'

@CommandArgument([
  { name: 'category', type: CommandArgumentType.CATEGORY },
  { name: 'name', type: CommandArgumentType.STRING },
])
static override async execute(ctx: IncomingCommand, args: {
  category: NonNullable<Awaited<ReturnType<typeof CardsDB.getCategory>>>
  name: string
}) {
  // args.category is already resolved, validated, non-null
}
```

(there's no generated type per spec — write the `args` annotation by hand,
matching whichever `*DB` method that type resolves through)

- **Types** (`CommandArgumentType`, `packages/common/commands/decorators.ts`):
  `NUMBER`, `STRING`, `HEX_COLOR` (normalizes to a leading `#`), `BOOLEAN`
  (`yes`/`sim`/`1`/`on`/`ativar` → `true`; `no`/`nao`/`não`/`0`/`off`/
  `desativar` → `false`, case-insensitive; anything else fails), `USER_MENTION`
  (reply-to always wins over a typed arg; else `@username` DB lookup or a raw
  numeric platform ID), `CARD` / `CATEGORY` / `SUBCATEGORY` (numeric → lookup
  by ID; else fuzzy `ilike` search with 0/1/N-result handling —
  disambiguation list on N), `VANITY_ITEM` (same ID-or-fuzzy-name shape, but
  needs a fixed `vanityType: 'background' | 'sticker'` on the spec since
  there's no single "any vanity item" lookup), `EMOJI` (a plain Unicode emoji,
  or a `<tg-emoji emoji-id="...">...</tg-emoji>` tag — see "Telegram premium
  custom emoji" below).
- **Only the last spec is greedy** (joins every remaining token) — and only
  for `STRING`/`CARD`/`CATEGORY`/`SUBCATEGORY`/`VANITY_ITEM`.
  `NUMBER`/`USER_MENTION`/`HEX_COLOR`/`BOOLEAN`/`EMOJI` always mean exactly one
  token. Every earlier spec eats exactly one token.
- **`nullable: true`** — a missing token resolves to `undefined` instead of
  failing. Use for "browse everything" defaults (`/cat` with no args) and
  "optional, default to self" args (`/profile [@user]`).
- **`guard?: (value, ctx) => boolean | string | Promise<...>`** — runs after
  a successful parse. `false` → generic usage fallback; a string → that
  specific message instead.
- **No cross-argument validation** — a guard only sees its own value.
  Cross-field checks (e.g. "these two IDs can't be equal") stay a manual
  check in the command body, right after both resolve.
- **Resolution failures reply exactly once**, then `execute`/`@Subcommand`
  is never called.
- **Not for `@QuickView`/`@Page`** — those take a single opaque `arg` string
  from a different dispatch path entirely (see below).
- Resolver: `packages/commandeer/services/commandArguments.ts`, split into a
  pure core (`parseCommandArguments` — safe/fast to unit test directly) and a
  thin shell (`resolveCommandArguments`) that sends the reply on failure.

### Telegram premium custom emoji

A Telegram premium custom emoji doesn't arrive as a normal Unicode character —
the raw message text only contains a fallback glyph at that position, with the
actual custom emoji ID living in a separate `entities`/`caption_entities`
array entry (`{ type: 'custom_emoji', offset, length, custom_emoji_id }`).
Command code never touches that directly: `telegram-inbound/customEmoji.ts`'s
`withCustomEmojiTags()` runs during inbound normalization (`telegram-inbound/index.ts`,
right where `content`/`caption` get read) and rewrites the message text so
every custom emoji becomes an inline `<tg-emoji emoji-id="...">fallback</tg-emoji>`
tag. Bold, italic, strikethrough and code come the same way and are lost from `content`; a command that keeps
what the player wrote (`/pasta texto`) takes them from `message.formatted`, the same text with the markdown back. By the time a command sees `ctx.args`, any premium
emoji is already this tag, as one contiguous token (no whitespace inside it).
`CommandArgumentType.EMOJI` (`/emojicard`'s emoji arg) accepts either that tag
or a plain Unicode emoji — see `parseEmoji` in `commandArguments.ts`. This is
also why `/emojicard`'s custom-emoji string is stored in the DB exactly as
this tag (not decoded further) — Telegram's Bot API natively understands
`<tg-emoji>` in HTML-parse-mode messages, which is how every reply already
gets sent, so no extra rendering work is needed there. Discord has no
equivalent, so the answerer keeps only the plain emoji inside the tag.

## Stateless callbacks: `@QuickView` and `@Page`

Both registered per-command and resolved **globally by name** at load time
(a `@Page`/`@QuickView` name doesn't have to belong to the command that
triggers it — e.g. `/bg` and `/sticker` share one `'vanities'` `@Page`
handler). Neither touches DBOS or Redis workflow state — everything needed
to answer lives in the callback data string itself.

**`@QuickView({ name })`** — ephemeral alert popup, e.g.:

```ts
@QuickView({ name: 'cardinfo' })
static async cardinfo(arg: string, clickerUserId: string): Promise<string> { ... }
```

Trigger via `{ text: '🧁', quickView: { handler: 'cardinfo', arg: String(id) } }`
in a `MessageReply.buttons` entry. The handler can also mutate data (see
`equip` in `vanity/comprar.ts`) as long as the write is instant and
idempotent-safe — no confirm step, unlike a purchase.

**Button data can be forged.** A modified Telegram client can send any `qv:`/`pg:` string to the bot, so the
handler name, `arg` and a page's `authorId` prove nothing. What can be trusted is `clickerUserId` and the chat,
the 4th parameter of a `@QuickView`. A staff button checks `chatId` against the staff group (`cards/upload.ts`), and
not `isAdmin`: most reviewers don't have that flag. A page about the player loads them from `authorId` with
`restricted: true`, never from an id in `arg`.

**A banned player's clicks stop in `processCallback`** (`packages/common/inbound/callback.ts`), before any queue, so a
handler doesn't check and the prompt isn't used up. What they type for `awaitTextReply` stops in `inbound/handler.ts`.
`cmd:` buttons are refused by `executeCommand`, like typed commands: all but `/start`. A new kind of button has to go below that check.

**`@Page({ name, restricted? })`** — in-place pagination:

```ts
@Page({ name: 'cat', restricted: true })
static async catPage(arg: string, page: number, authorId: string) {
  return { content, photoUrl?, hasNext, totalPages? }  // or null if arg no longer resolves
}
```

Set `restricted: true` whenever the page content is viewer-specific (the
worker enforces it, showing a "not your action" alert on a mismatched
click instead of silently no-oping). On an unrestricted page of someone private, only they turn the pages
(`mayTurnPage` in `services/guards.ts`). Trigger page 0 directly from the
command's own `execute()` by calling the *same* `renderPage()` function the
`@Page` handler calls, and the same `pageNavRow()` helper — don't hand-build
page 0's button row separately.

The handler receives `(arg, page, authorId, platform, chatId)`. Guards are **not** re-checked on a
page click, so a page with staff-only content checks for itself (see `main/commands.ts`).

Turning a page can't take the picture off a message: decide once for all the pages whether there is one (`renderFolder`).

A row with one button per category (`/wish`, `/cts`, `/troco`, `/duplicados`): `categoryButtonRows` in `services/categoryButtons.ts`.

Filters on top of pagination: `@girae/common/utilities/pageFilters`
(`parseFilterArg`/`buildFilterArg`/`applyFilters`/`filterAdviceText`/
`filterButtonsRow`) — see `cards/clc.ts` for the reference usage.

## Buttons that start a fresh command

```ts
buttons: [{ text: '💸 Comprar', runCommand: { name: 'comprar', args: [String(itemId)] } }]
```

Encoded as `cmd:{name}:{args.join(',')}` (args must not contain commas),
routed straight back through the normal command queue — guards included,
indistinguishable from the clicker having typed it. Use this instead of
duplicating a workflow's logic behind a "button version."

## Database layer conventions

- One `*DB` class per domain (`CardsDB`, `UsersDB`, `VanitiesDB`, `AuditDB`,
  `PromoDB`) in `packages/database/{name}.ts`. Methods are static fields
  built with `maybeTransaction()`, not `@decorator`-annotated methods:
  ```ts
  static getCategory = maybeTransaction('getCategory', async (client, id: number) => {
    const [category] = await client.select().from(categories).where(eq(categories.id, id)).limit(1);
    return category;
  })
  ```
  `client` is injected automatically (a DBOS-durable transaction inside a
  running workflow, or a plain/transactional fallback otherwise) — callers
  never see or pass it. **Use `maybeTransaction()` for every new method**,
  not a raw `db.select()`/`db.transaction()` call.
- **Exception**: a pure read with no atomicity requirement (e.g. reading a
  single global settings/singleton row) should be a *plain* function using
  `db` directly, not `maybeTransaction`-wrapped — if it's ever called from
  inside another already-`maybeTransaction`-wrapped method's body (which a
  shared read helper often is), wrapping it too would nest one transaction
  inside another, which isn't safe to rely on. See `EconomyDB.getState()`/
  `getInflationRate()` (`packages/database/economy.ts`) for the pattern:
  reads are plain, only the mutations (`setInflationRate`, etc.) are
  `maybeTransaction`-wrapped.
- **Inside a transaction, read through its `client`.** A helper that uses `db` takes a second connection while
  yours stays open, so on the website a burst of requests as big as the pool (15) waits on itself forever. Fetch the
  value before the transaction, as `discardUserCards` does with the income rate, or let the helper take the client:
  `EconomyDB.getAllocatedPortion(id, client)`.
- **Deadlocks are retried by `maybeTransaction`.** Some paths lock the player's `users` row first (draws, the store, auctions) and
  others a card row (selling, trading), so two at once can deadlock. Postgres undoes one and it runs again, which is why a
  `maybeTransaction` body must only touch the database: anything else in it (a message, Redis) could happen twice.
- The non-DBOS fallback is a real `db.transaction(...)`, not a bare client —
  a multi-statement method still rolls back atomically outside a workflow
  (e.g. in a test).
- Prefer one joined query over N+1 (e.g. a `LEFT JOIN userCards` scoped to a
  user instead of querying ownership per-card in a loop).
- Case-insensitive search: `ilike(column, \`%${query}%\`)`. No full-text
  search index exists — ILIKE is the accepted approach everywhere.
- `getOrCreateX(name, ...)` for anything referenced by a not-yet-existing
  name (categories, subcategories).
- Duplicate-name checks that matter need a **DB-level unique constraint**,
  not just an app-level check-then-insert (TOCTOU race).
- Reuse a shared helper across `*DB` classes when the same check appears in
  more than one command — e.g. `UsersDB.isViewable(viewerId, target)`
  (`target.id === viewerId || !target.privacyMode`) is the single source of
  truth for every "can this viewer see that user's stuff" check (`/profile`'s
  avatar, `/wish`, `/cards`' reply-to-view). Don't reimplement that
  condition inline in a new command.
- **Any new `userCards` insert site must set `tradable` from the recipient's
  `users.makeCardsTradeableByDefault`** — the column's own DB default is
  `false`, so an insert that omits it silently ignores `/autotroca`
  regardless of what the recipient configured. `addUserCardWithClient`
  (`CardsDB.addUserCard`) and `GachaLogic.runBulkDraws` already do this
  correctly (look the flag up, pass it into `.values({..., tradable})`); this
  exact gap was found and fixed in `CardsDB.executeTrade`/`executeMixedTrade`'s
  `increment`/`incrementCard` helpers, which had been inserting the
  recipient's new row with no `tradable` field at all (bit every trade-based
  card gain — `/doarclc`, `/trade`, `/tradedisco` — until fixed; see
  `packages/database/tests/cards/tradable.test.ts`). Grep for
  `insert(userCards).values(` before adding another card-granting code path
  and make sure whichever one you're adding pulls this same lookup, rather
  than trusting the column default.
- **Trades have one implementation**: `CardsDB.executeMixedTradeWithClient` (plain, takes
  the caller's transaction). `executeTrade` and `executeMixedTrade` are thin
  `maybeTransaction` wrappers over it - change trade behaviour there, once. Same idea in
  `DiscotecaDB`: every "take N copies" path goes through the private `decrementEntry`,
  and every gain through `grantWithClient`, which returns the count before and after.
- **Any reply rendering a user-sized list needs a page or a cap**: Telegram rejects text over 4096
  chars and the user gets no answer at all (`/compare` and `/help` did this in prod). A list people
  browse gets a `@Page` (`cards/compare.ts` pages two lists at once); a confirmation or the result of
  a bulk action uses `capLines()` (`@girae/common/utilities/capLines`), which adds `…e mais N`.

## Testing: every new DB method and every command with real branching needs a test

This isn't optional polish — it's how regressions get caught before they
reach production, and how a later agent verifies a change actually works
instead of trusting a diff by eye.

- **New/changed `*DB` method → a `bun:test` file** next to the existing ones
  (`packages/database/tests/{domain}/methodName.test.ts`), asserting against
  the **real local Postgres** (see `01-setup.md`). No DB mocking layer exists
  in this codebase and none should be added — the whole point is exercising
  real SQL.
- **New command with any branching** (a guard, a privacy check, a
  found/not-found split, a toggle) → an E2E-style test that calls the
  command's `execute()` (or `@Subcommand` method) directly against real
  inserted rows, not just the underlying DB method in isolation — this is
  what actually proves the command's *decision logic* is wired correctly,
  since `@CommandArgument` resolution and the command body are separate
  layers that can each be individually correct but still wired together
  wrong.
- **Use the shared test harness (`@girae/tests`) for setup, always** — don't
  hand-roll a `db.insert(users).values(...)` + a matching `db.delete()` chain
  in `afterAll`, and don't hand-roll another local `IncomingCommand` builder.
  This used to be duplicated (with subtle variations) across nearly every
  test file in the repo:
  ```ts
  import { TestFixtures, fakeCtx } from "@girae/tests";

  describe("...", () => {
    const fx = new TestFixtures();
    let userId: number;

    beforeAll(async () => {
      userId = (await fx.user({ displayName: "Test X" })).id;
      const categoryId = (await fx.category({ name: "Test Category" })).id;
      const subcategoryId = (await fx.subcategory({ categoryId, name: "Test Sub" })).id;
      await fx.card({ name: "Test Card", subcategoryId }); // omit subcategoryId for a bare card
    });

    afterAll(() => fx.cleanup()); // reverse-creation-order teardown, automatic
  });
  ```
  - `fx.user()`/`fx.category()`/`fx.subcategory()`/`fx.card()`/`fx.storeItem()`
    each create through the **real** `UsersDB`/`CardsDB`/`VanitiesDB` method
    production code calls (`ensureUser`, `createCategory`, `createCard`, ...),
    not a raw insert that reimplements what that method already does — a test
    suite that recreates its own version of "how to create a user" drifts
    from prod behavior over time and stops actually proving anything. `card()`
    is the one exception: with no `subcategoryId`, it does a bare `cards`
    insert, since `createCard` requires a subcategory and plenty of tests
    don't care about one.
  - `fx.onCleanup(fn)` registers anything the built-in helpers don't cover
    (a join-table row, an unusual FK) — cleanup runs LIFO (most-recently-
    registered first), so register a safety-net delete for something that
    might still reference an earlier fixture *after* creating that later
    thing, not before, or it'll run in the wrong order relative to it.
  - `fakeCtx({ name, authorId, args?, platform?, replyToAuthorId?, workflowID? })`
    builds the synthetic `IncomingCommand` for calling a command's `execute()`
    directly — replaces every file's own `ctx()` function.
  - Need a fresh set of fixtures per-test rather than once for the whole
    file (e.g. a test that mutates/deletes its own fixtures, like a merge)?
    Instantiate `new TestFixtures()` inside `beforeEach` instead of once at
    the top of `describe`, and call `.cleanup()` in `afterEach`.
  - `anyRarityId()` (also from `@girae/tests`) returns (and caches) any
    existing rarity id — rarities are a small, static catalog, safe to reuse.
- **Reply content assertions are optional and can be skipped in favor of
  asserting the underlying decision** (e.g. `UsersDB.isViewable(...)`
  returning the right boolean for the same rows) when going through the real
  reply pipeline. Two options for a command that does call `reply()`:
  - `bootstrapCommandeerWorkers()` + calling `execute()` directly, checking DB
    state afterward. To look at the reply, use `sentMessages` with `lastReply`
    or `waitFor` (all `@girae/tests`), never right after `execute()` resolves:
    the reply goes through a real BullMQ round-trip and can lag behind.
  - **The fake Telegram is always on and as strict as the real one**
    (`packages/tests/engine/`, installed by `setupTestEnv.ts` for every test,
    and the same code the playground runs on). There is nothing to mock per
    file. It refuses text over 4096 characters, button data over 64 bytes and
    edits to messages that were never sent, so use ids shaped like the real
    ones: leave `fakeCtx`'s workflow id alone or pass a bare
    `Bun.randomUUIDv7()`, and click on `sentMessages[n].id` instead of a
    made-up message id. Uploads go to a temp folder, not to the bucket.
  - Prefer asserting the same underlying guard/DB state the command checks
    rather than racing the reply queue. **Avoid chained `expect(promise).resolves...`
    and `expect(promise).rejects...` matchers entirely** — under `bun test`
    (v1.3.14) both have been observed to hang the whole file past its 5s
    timeout even when the awaited call resolves/rejects in milliseconds
    (confirmed via standalone repro scripts calling the exact same code
    outside `bun test`, which returned instantly both times). This isn't
    limited to command-level `execute()` calls — it reproduced on a plain
    `maybeTransaction`-wrapped `*DB` method too
    (`CardsDB.executeTrade`/`executeMixedTrade`), so treat it as a `bun test`
    quirk with the chained-matcher API itself, not something specific to the
    messaging pipeline. Use a plain `await` instead:
    - Expecting success: `await theCommand.execute(...)` (no throw) instead
      of `expect(promise).resolves.toBeUndefined()`.
    - Expecting a rejection: manual try/catch —
      `let threw: unknown; try { await p } catch (e) { threw = e }` then
      `expect(threw).toBeInstanceOf(SomeError)` — instead of
      `expect(promise).rejects.toBeInstanceOf(SomeError)`/`.rejects.toThrow(...)`.
    This cost real debugging time on the `/leiloar`/`/lance` tests (now
    unified into `/leilao`, `tests/leilao/leilao.test.ts`; the `.resolves`
    case) and again on the Discoteca trade tests (the `.rejects` case) before
    the pattern itself was found to be the cause, not the code under test.
  - **Never `mock.module()` a shared module** (like
    `@girae/common/dbos/messaging`) at the top of a test file expecting an
    `afterAll` to cleanly restore it — `bun test` shares one module registry
    across every file in a run, so the mock can leak into and permanently
    rebind another test file's imports before your restore ever runs. This
    is exactly what broke an unrelated promo-code test the first time it was
    tried here.
- **Testing a `DBOS.workflow()` command that also has a `@CommandArgument`
  confirm step** (e.g. `/hipoteca`): calling `execute()` directly the way
  `fakeCtx` normally implies skips `@CommandArgument`'s string-parsing
  entirely — that parsing happens in `runCommand`
  (`packages/commandeer/services/commandArguments.ts`), not inside the
  decorator, so a direct call receives `args: undefined`. Pass the
  already-resolved args object as the second argument instead (same trick
  `privacy.test.ts` uses for a plain command), and drive the workflow like:
  ```ts
  const handle = await DBOS.startWorkflow(MyCommand, { workflowID }).execute(ctx, { target: platformId })
  await new Promise(r => setTimeout(r, 500)) // let it reach DBOS.recv and register the listener
  await DBOS.send(workflowID, { value: true }, 'my:confirm')
  await handle.getResult()
  ```
  Assert DB state after `getResult()`, not reply content (see above).
- **Test helpers that exist so you don't hand-roll flakiness** (`@girae/tests`):
  - `waitFor(fn, { label })` — poll until `fn` is truthy instead of a fixed
    `setTimeout` sleep. Poll the *db row* the command changes when you can; it
    is the only thing that doesn't depend on the reply queue. `platform: 'none'`
    replies are dropped by the answerer (`answerer/handler.ts`), so they never
    reach `sentMessages` — waiting for a message on that platform just times out.
  - `lastReply(sentMessages)` — waits until a reply exists and the stream goes quiet, then
    returns the newest. Use it instead of "sleep 1s, read `sentMessages.at(-1)`", which reads
    too early under load and then sees whatever stale message was last.
  - `awaitRecv(workflowID, n)` — resolves once a workflow is parked on its nth `DBOS.recv`
    (a recv records a `DBOS.sleep` step before blocking). Only needed when the test mutates db
    state *between the prompt and the click* (the TOCTOU tests). **`DBOS.send` is durable**: a
    plain `send → getResult()` needs no wait at all, even before the workflow reaches `recv`, and
    successive sends to one topic are consumed in order. Don't add a sleep "so it can register
    the listener" — there is no listener to register.
  - `caught(promise)` — returns what a promise rejected with, for
    `expect(await caught(p)).toBeInstanceOf(X)`; use it instead of `.rejects`.
  - `futureCutoff()` — for any "claim everything older than X" call on rows the
    test just created. Postgres `now()` stamps `createdAt` and can sit a few ms
    ahead of the host clock, so a plain `new Date()` cutoff misses the row now and then.
  - `TestFixtures` teardown is FK-aware (`deleteById` falls back to a cascading
    delete when a parent row is still referenced), so a test that creates a
    `user_discoteca`/trade/auction row through a real `*DB` method no longer
    orphans fixtures when it forgets its own cleanup — don't rely on that for
    rows that outlive the fixture, though.
  - **`/girar *` picks from every category in the db**, and a draw that lands on an empty one isn't spent. A test that
    counts its draws narrows `CardsDB.getCategories` with `spyOn` and restores it, like `girarDrawLimit.test.ts`.
  - **Never assert on global state of a shared db** (the global top-1 of a
    ranking, "the fresh row lands on the last page", "the draw offers my fixture
    genre"): a populated db breaks all three. Look your own fixtures up by id.
  - **CI runs on a fresh db** (migrations plus three rarities, no cards). Don't rely on seeded data: the storefront
    migration seeds nothing there, so use `seedStorefront(fx)`.
- **Sequence hygiene**: if a test deletes rows at the current max ID for a
  table (common when the DB already has other data), reset that table's
  identity sequence afterward (`setval(pg_get_serial_sequence(...), MAX(id))`)
  or a later insert can collide. If you hit
  `duplicate key value violates unique constraint` on a test that looks
  otherwise correct, check for orphaned rows from a previous crashed run
  before assuming your new code is at fault — see `05-debugging.md`.
- Run the whole suite (`bun test` from repo root) before calling a change
  done, not just the file(s) you touched — a shared module (guards, a `*DB`
  method, `messaging.ts`) can affect commands you didn't mean to touch.

## The bot's writing style

Every reply string in this codebase follows the same voice — match it
exactly, don't default to a generic/corporate tone:

- **Commands to the player take the "você" form**: `Tente de novo`, `Confira`, `Verifique`, `Me chame`, never
  `Tenta`, `Confere`, `Verifica`, `Me chama`. This goes for the Mini App and the website too.
- **Portuguese first, informal "você."** Casual contractions are fine
  (`"Vish..."`, `"Chega de..."`). English aliases exist alongside Portuguese
  ones. The English of a reply keeps the same humor, not the same words.
- **Markdown, not HTML.** `**bold**`, `` `code` ``, `_italic_` — never `<b>`/
  `<code>`/`<i>`. `processMarkdown()` in `packages/answerer/platforms/telegram.ts`
  handles the conversion to whatever Telegram needs.
- **Always `escapeMarkdown()` user-controlled text** (display names, bios,
  card names someone typed) before interpolating it into a reply — from
  `@girae/common/utilities/markdown`. Never skip this for a name/string that
  ultimately came from user input.
- **Emoji as structural markers, not decoration.** A leading emoji signals
  what kind of line it is: 🃏 a card, 💝/💔 wishlist add/remove, 🔒 a privacy
  block, 😅/😔 a soft/friendly error, ✅/❌ confirm/cancel, 🎲 a count, 📃 a
  page indicator. Reuse `EMOJI` (`packages/commandeer/constants.ts`) and
  `cativeiroEmoji(count)` rather than inventing new ad-hoc icons per command.
  Note: `cativeiroEmoji()` is a purely cosmetic tier badge (🏆/👑/.../✨) shown
  next to a duplicate-count, unrelated to the *cativeiro* customization
  feature (`/cativeiros`, `/upload`, `/emojicard`, `rarities.cativeiroThreshold`)
  described below — the two share a name but not a mechanism.
- **Errors are gentle, never terse.** "Não encontrei..." + a clarifying
  question ("Ele já usou a bot?", "Talvez você marcou a pessoa errada?"),
  not a bare "not found." A blocked action explains *why*, in the same
  friendly tone, e.g. `"Essa pessoa ativou o modo privado, então não dá para
  ver o perfil dela. 🔒"` — not an HTTP-error-flavored refusal.
- **`mention(platform, userId, name, on?)`** (`@girae/common/utilities/mention`)
  builds the platform-correct way to reference another user in running
  text — a Telegram deep-link markdown mention or a Discord `<@id>`. Use it
  instead of hand-building either format, and don't nest it inside another
  markdown link (`[mention(...)](...)`) — that breaks the markdown, since
  `mention()` itself already returns a link on Telegram. Pass `on` when the
  message goes to another platform (the staff review of an upload): it then
  only writes the name.
- **Confirmation flows use ✅/❌ with `color: 'success' | 'danger'`**
  (Discord-only button coloring, ignored on Telegram) — see any
  `awaitMultiPartyChoice`/button-confirm command.

### Writing text that sounds like the bot

Before writing a reply, open two commands that do something similar and copy their layout. Text invented from
scratch comes out sounding like an ad. Here is `/procurase` written that way, then what the bot really says:

> 🚨 **ATENÇÃO, COLECIONADORES!** Um card extremamente raro está à solta! Será que você tem o que é preciso para
> encontrá-lo? Corra, porque o tempo está passando!

> 🤠 **PROCURA-SE!**
>
> 🥇 `10876`. **Emily Dickinson**
> 🧳 _Autores_
>
> 💰 O xerife paga **100.000** moedas por este card.
> 📆 Ele fica procurado por mais **4 dias**.

**Layout**

- A card is always `cardLabel` (rarity, id, bold name), an album or single is `entryLabel`, and the collection goes
  on the next line in italics. Repeated copies are `copies(count)`: `` (`3x`) ``. Never show `0x`.
- One fact per line, with the emoji in front of it. A blank line separates blocks: what it is, the details, what to do.
- The player's line (`👾 id. name`) goes last.
- Bold is for the number or name the player is looking for, not for whole sentences.

**Wording**

- Say what happened, then what to do next, with the command: "Você não está em uma troca de cards." / "Para adicionar
  ou remover, use `/quero id`."
- Before something permanent, say what the player gets or loses and stop there: "Você vai receber **300** moedas. Não
  será possível desfazer esta ação." Not "Não dá para desfazer", which is too informal.
- When it works, name the result: "💝 **Louro José** entrou na sua lista de desejos." Skip "com sucesso".
- When it doesn't, use "Não encontrei", "Não foi possível" or "Você não tem", never "Não deu pra" or "Ocorreu um erro".
- Players say "card", "coleção", "giro" and "a bot". Not carta, personagem, subcategoria or "o bot".
- Real numbers come from the code (`{max}`, `{coins}`), formatted with `num()`. Counts use `Plural`.
- The humor is dry and short, and it lives in refusals and dead ends: "💳 Pix recusado, sem coca hoje…", "Brigaram?".
  One joke per message. None when the player lost something because of us.

**Cut these on sight**

- Hype: "extremamente raro", "incrível", "prepare-se", "corra", and exclamation marks on every line.
- Questions the text answers itself ("Quer ganhar moedas? Então..."), and "Será que você consegue?".
- "Não é só X, é Y", groups of three adjectives, em dashes, and a closing line that repeats the first.
- Explaining the feature inside its own reply. That belongs in `/ajuda` and the player guide (`texts/guide/`).

English follows the same rules and gets its own sentence instead of a word-by-word translation. Then read both out
loud: if you wouldn't send it to a friend in the group, rewrite it.

## Checklist for a new command

Before the first step, the command's replies were approved as pictures, see
`07-proposals.md`.

1. Pick the cheapest tier that fits: plain / DBOS workflow / `@Page`
   pagination — see `04-dbos.md`.
2. Check what already exists on the relevant `*DB` class before adding a
   query method. Grep first.
3. Declare a `@CommandArgument` spec for anything beyond a no-arg command —
   check whether an existing type already covers the lookup.
4. Pick aliases that match the tone above and, for a staff command, its `guards`.
5. Public command? Add its texts and replies in every language, then run `bun run i18n:build` and
   `bun run commands:export`. See "Command texts" and "Replies, in every language".
6. Reuse `EMOJI`/`cativeiroEmoji` from `constants.ts`.
7. Write the DB-method test(s) and the command E2E test(s) — see "Testing"
   above. Don't treat this as optional. Then play it in the playground, see `05-debugging.md`.
8. Staff mutation? Call `AuditDB.log(userId, action, metadata)`,
   `action` as `'{noun}.{verb}'` (`card.create`, `category.imageUpdate`).
   Skip this only when the `*DB` method itself already writes the audit row
   because it's *functionally* required there, not just for observability —
   `UsersDB.undoLastMergeForUser` (`/unlink`) is the example: it has to
   claim-lock the originating audit log row regardless (same
   `revertedAt`/`revertedByAdminId` shape as `AuditDB.revertDonation`, see
   `06-prod-operations.md`), so a second `AuditDB.log` call from the command
   would just be a duplicate entry for the same action.
9. Does your command grant the user a card (a new draw mode, an admin gift
   command, ...)? Emit `cards:new` via `emitCardsNew`/`emitHook`
   (`packages/commandeer/loaders/hooks.ts`) right after the `*DB` call that
   incremented `userCards.count`, the same way `/girar`/`/girarauto`/`/trade`
   do — see `02-architecture.md`'s "Hooks" section. Don't hand-roll the
   cativeiro-threshold check inline; the existing hook already does it. For an album or single it is
   `emitDiscoNew`, with what `DiscotecaDB.grantWithClient` returned.
10. Does your command take cards away (a new discard mode, an admin removal
   command, ...)? Decrement `userCards.count` inside the same DB transaction
   that reads/writes the row, and if the row survives (`count > 0`) but drops
   below the card's rarity's `cativeiroThreshold`, null out
   `customEmoji`/`customMediaUrl`/`customMediaType` in that same transaction
   — see `CardsDB.discardUserCardsTx`/`executeTrade`'s `takeCards()` for the
   pattern. This is deliberately *not* done via the `cards:new`-style hook
   system: it's an ownership invariant ("you can't keep a customization for
   a card you're no longer eligible for"), not a notification, so it belongs
   in the same atomic write as the decrement rather than a best-effort
   post-commit listener. For the Discoteca, `DiscotecaDB.decrementEntry` does it in the one statement every loss uses.
   Cards and entries share the rest: `services/cards/cativeiro.ts` takes a `CativeiroKind`, and a submission points to a
   `cardId` or an `entryId`, never both.
11. The same invariant cuts the other way too: any write that *grants* a
    customization (`setUserCardCustomEmoji`, `approveCativeiroSubmission`)
    must re-check `count >= cativeiroThreshold` at write time, inside the
    same atomic UPDATE — not just at guard/argument-resolution time. The
    gap between a `@CommandArgument` guard resolving and the write actually
    happening is real (a `/upload` review can sit pending for hours/days;
    even `/emojicard`'s guard→execute gap is a real, if small, window), and
    a concurrent discard/trade can land in it. Fold `userCards.count >=
    (threshold subquery)` straight into the `UPDATE ... WHERE` — see
    `CardsDB.setUserCardCustomEmoji`/`approveCativeiroSubmission` — so a
    stale write can't resurrect a customization the decrement path already
    correctly cleared. Return a distinct `not_eligible` reason (as opposed
    to `not_pending`/etc.) so the caller can message the user/reviewer
    accordingly instead of silently no-oping.
12. `bun test` clean, `bun run check` (in `website/`, if touched) clean.
