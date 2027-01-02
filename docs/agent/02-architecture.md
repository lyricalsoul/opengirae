# Architecture

openGIRAÊ is a Bun workspace of small, single-purpose worker processes that
never call each other directly — every hop between them goes through a
BullMQ queue (Redis-backed) or, for genuinely stateful multi-step flows, a
DBOS workflow (see `04-dbos.md`). No process holds request-scoped local state
that another process needs to see.

## Packages

| Package | What it does |
|---|---|
| `@girae/common` | Shared types (`Message`, `IncomingCommand`, `PendingResponse`, ...), the `Command`/`CommandArgument`/`Subcommand`/`QuickView`/`Page` decorators, BullMQ queue definitions, the messaging API (`reply`, `awaitTextReply`, `awaitMultiPartyChoice`), logger, avatar refresh, Ditto (image-gen) client, Mistral client. Nothing platform-specific lives here. |
| `@girae/database` | One `*DB` class per domain (`CardsDB`, `UsersDB`, `VanitiesDB`, `AuditDB`, `PromoDB`) in `packages/database/{name}.ts`, plus Drizzle schemas in `packages/database/schemas/`. See `03-commands.md`'s database conventions section. |
| `@girae/services` | Home for third-party service integrations. `apple-music/` wraps `@syncfm/applemusic-api` (search, full-resource fetch, artwork URL resolution, cached/tagged preview-audio processing) for Discoteca (Phase 2+). `@girae/common`'s `mistral.ts` migrates here in a later, separate change. |
| `@girae/i18n` | Player-facing texts in Portuguese and English. Written in `texts/**.pkl` (one small file per area), turned by `bun run i18n:build` into the git-ignored `generated/<language>/`. `index.ts` has `fill` (placeholders), `plural` and `toLocale`. The language each player's app reports is saved on every message in `linked_accounts.language` (`UsersDB.touchUsername`), and `users.language` holds the `/idioma` choice, which wins. `UsersDB.getLocale` resolves both; `@girae/common/replies` gives the reply texts (see `03-commands.md`). |
| `@girae/telegram-inbound` | Long-polls (or webhooks) Telegram via `telegramsjs`, normalizes an incoming Telegram message into the platform-agnostic `Message` shape, and pushes it onto `commandQueue`. Also handles Telegram-only quirks (topic/thread reply detection, `@othertbot` mention stripping, avatar refresh throttling). |
| `@girae/discord-inbounder` | Same job for Discord, via `discordeno`. Discord commands are real slash commands (registered every time it starts, and by the staff's `/sync`), not free-text `/name` parsing — see `packages/commandeer/services/discordCommands.ts`. `interactions.ts` has 3 seconds to confirm each command, then queues it; `cmd:` buttons go the same way, so they answer in a new message. |
| `@girae/commandeer` | The actual command engine: loads every file under `commands/{all,isAdmin}/`, resolves `@CommandArgument`s, runs guards, dispatches to the matching `Command`/`@Subcommand`/`@QuickView`/`@Page` handler, and (for `useWorkflow: true` commands) launches a DBOS workflow. Pushes replies onto `responseQueue`. Also loads `hooks/*.ts` the same way (see "Hooks" below) and emits domain events (`cards:new`) from inside command bodies. |
| `@girae/answerer` | Consumes `responseQueue` (Telegram) and `discordResponseQueue`, does platform-specific formatting (Markdown→Telegram, Markdown→Discord embed) and rate-limit-aware sending, retries on transient failure. |
| `website` | SvelteKit app, two independent surfaces (plus the public pages under `src/routes/[[lang=lang]]/`: landing page at `/`, player guide at `/guia`, sign-up and sign-in with an email at `/beta/criar` and `/beta/entrar`, command list at `/commands`, privacy policy at `/privacy`, each also in English under `/en`; their texts are in `packages/i18n/texts/site/`, and the numbers in the landing copy are fixed text, not queries. `src/lib/server/locale.ts` sends a first visit to `/en` when the browser doesn't ask for Portuguese, and the header link saves the choice in the `lang` cookie. Titles are drawings found by their text, so a changed title needs `website/scripts/lettering.py`, and a test fails until it is drawn): the Mini App (`/app` routes — cards/collections/store/inventory, on Telegram, as a Discord Activity and in a browser, see "Player sessions") and an admin panel (`/admin` routes — cards/categories/users/promo-codes CRUD, `better-auth` + OIDC login). Talks to `@girae/database` directly via tRPC routers (`website/src/lib/trpc/routes/`), not through the bot's queues, except for draws ("Draws on the site"). |
| `live/` | Small Phoenix service that tells open pages of the site something new arrived. The only part in Elixir, and not a bun package. See "Notifications". |
| `@girae/tests` | Shared test helpers: the engine shared by the test suite and the playground (`engine/`: fake Telegram, isolated environment, local file storage, tracing), `bootstrapCommandeerWorkers()` (spins up DBOS + the commandeer/answerer workers for tests that need a real reply round-trip). Also owns `scripts/investigate.ts` and the local playground (`playground/`) — see `05-debugging.md`. |

## Message flow

```
Telegram/Discord
  → telegram-inbound / discord-inbounder   (normalize to Message)
  → commandQueue                            (BullMQ)
  → commandeer                              (parse args, guards, dispatch)
      → useWorkflow? DBOS.startWorkflow(...) : direct call
  → reply() called from inside the handler
  → responseQueue or discordResponseQueue   (BullMQ; `responseQueueOf(platform)` picks it)
  → answerer                                (format + send)
  → Telegram/Discord
```

Button clicks and other callbacks take a parallel path: `callback.ts`
(`packages/common/inbound/callback.ts`) parses the callback data prefix
(`qv:`, `pg:`, `cmd:`, or a DBOS-`recv`-coupled event key) and routes to one
of three more BullMQ queues, all consumed by `commandeer`'s `worker.ts`:

- `quickViewQueue` — `@QuickView` handlers (ephemeral popup answers)
- `pageQueue` — `@Page` handlers (in-place pagination)
- `resumeQueue` — resumes a suspended DBOS workflow via `DBOS.send`

`worker.ts` also consumes `{site}`, where the website asks for draws and waits for the answer. See "Draws on the site".

A `cmd:name:args` callback (a button that should behave like the clicker
typed a command) goes back through `commandQueue`, indistinguishable from a
real typed command. See `03-commands.md` for what `@QuickView`/`@Page` are
and when to reach for each.

**Free text** (not starting with `/`) is checked against a pending
`awaitTextReply` registration (`pendingText:{chatId}:{authorId}` in Redis) by
`packages/common/inbound/handler.ts`, and if one exists, resumes the waiting
DBOS workflow via `DBOS.send` instead of being dropped.

**Loading commands outside commandeer** (`discord-inbounder` does it for the slash command list):
`loaders/commands.ts` imports the queue first on purpose. Without that, Bun 1.3 ran the command
files before the Redis connection was ready and the process crashed on every boot. Nothing a command
file imports may open a connection or a listener at import time either: the reply listener is opened by
`listenForReplies()`, from commandeer's `worker.ts`. `discord-inbounder/tests/boot.test.ts` covers both.

## Mini App / website conventions

- **SvelteKit 3.** Imports from `src/lib` are `#lib/...` with the extension (`#lib/app/texts.ts`), and matchers are all in `src/params.ts`.
- **A new environment variable has to be in `src/env.ts`**, or it's undefined with no error. Read it through `#lib/server/env.ts`, which is also what tests replace.
- **better-auth waits for the staff sign-in server when the site starts**, so `hooks.server.ts` only asks it for a session when there is a staff cookie.
  Without that, every page would hang when that server does.

- **Errors go to Tombo**, a separate error server. `hooks.client.ts` sends what nobody caught in a page, when `TOMBO_URL` is set,
  and `hooks.server.ts` what failed in a `load` or in tRPC, when `TOMBO_SERVER_URL` is. Tombo only takes the pages' key from `girae.io`, so a new domain has to be added there. The code is in `lib/errors/`: `tombo.js` is Tombo's own `client.js`, so copy it
  again instead of changing it, and a server error goes through `clean()`, because a failed query has its values in the message.
  Send the route and never the address, which can have an @, and ids and never what someone wrote: `ids()` only lets numbers through. Each error says its version, from `GIT_COMMIT_SHA` in the build. To see the
  written code and not the built one, build with `SOURCE_MAPS=1` and run Tombo's `upload.js` with the services `site` (`build/client`, with `--delete`)
  and `site-server` (`build/server`). The Docker build doesn't do that yet. If what is sent changes, change the privacy policy too.

- **Rules shared with the server live in `@girae/database/auctionRules`** (pure, no db
  imports, safe in the browser bundle): `computeMinimumBid` is what `placeBid`, `/leilao lance`
  and the site's "lance mínimo" button all use. Don't re-implement a server rule in a `.svelte`
  file; it drifted once already. Anything importable by the client must stay free of `pg`/drizzle
  value imports.
- **Every list goes through `createPaginatedList(fetcher, key)`** (`lib/paginatedList.svelte.ts`) and
  ends with `<InfiniteScrollSentinel list={...} />`. The key drops rows a shifted page repeats, since a
  duplicate `{#each}` key crashes the page. Render `LoadError` (with `onRetry`) when
  `error && items.length === 0` rather than the empty-state text, which would claim "nothing here".
  Never reload a list from an effect that checks `items.length === 0`: an empty answer loops forever.
- **Paged queries need a unique last sort column** (`orderBy(coins, users.id)`), or tied rows repeat
  or go missing between pages.
- **Search inputs go through `debounced(() => query)`** (`lib/debounced.svelte.ts`).
- **A failed action is reported with `toast.error`** (`lib/stores/toast.svelte.ts`): `AppToast` shows it
  in the Mini App, `Toaster` in the admin panel. Admin grids share `gridTheme` from `lib/grid.ts`.
- **Any `await` on a tRPC call in a component needs a `try/catch/finally`**: the loading/busy flag
  is reset in `finally`, or one failed request leaves a dialog or button stuck forever.
- **Set a background image with `bgImage(url)`** (`lib/css.ts`), never a hand-built
  `url(${...})`; an unquoted address breaks on spaces/parentheses and can inject css.
- **Cards and the discoteca share their screens.** The switch on the Cards and Collections tabs sets `shelf.kind`
  (`lib/app/shelf.svelte.ts`), and both tabs are remounted when it changes. An item with a `type` is an album or single;
  card ids and entry ids repeat, so ask `telegramTrpc.telegram[kindOf(item)]`, never `.cards` directly. What a player can do
  with an item (sell, wish, mark as tradeable, favorite groups) is written once in `routes/telegram/shelf.ts` and spread into
  both routers. `wordsFor(kind)` gives the texts: `discoteca.pkl` replaces the ones in `cards.pkl` that have the same name.
- **A banned player is refused by every Mini App route**, in `playerProcedure` (`FORBIDDEN`, message `banned`). Build a
  player route on it and never on a bare `t.procedure`, or it skips that: the bot's own check (`services/commands.ts`)
  never runs for the website. `middleware/banned.test.ts` walks every `telegram.*` procedure.
- **Routes take the player from `ctx.player`** (`user`, `platform`, `platformId`), never from a platform's id and never with
  `'telegram'` written in. `user` was read when the request came in: read it again after a write that was refused.
  The router is still called `telegram` and its client `telegramTrpc`; both serve every platform.
- **An address from outside goes through `assetUrl(url)`** (`lib/app/assets.ts`) in a `src`, `fetch` or `new Audio`, or it's
  blocked inside Discord. `bgImage` already does it. A new host also needs a mapping, see `01-setup.md`.
- **The Mini App has two layouts, split at 1024 px** (tailwind's `lg:`). Below it, the phone's: a tab bar, full pages and
  sheets from the bottom. From it on, `routes/app/+page.svelte` draws `Sidebar`, and what a phone opens over the page opens
  beside it in `SidePanel`. Use `lg:` for sizes, and `wide.current` (`lib/app/wide.svelte.ts`) only when the markup changes.
  Rules for new screens: a tab's `Navbar` spreads `{...topbar}`; actions on an item go through `ItemActions`, which is a sheet
  or a panel by itself; a view with its own `Page` goes in `<SidePanel bare>`, keyed by what it shows, because on a computer
  another one can be picked while it is open. For the same reason, switching lists has to close the panel. A bar stuck to the bottom needs `lg:absolute lg:bottom-0`.
  The Mercado is two pages side by side (`MarketTab`). Check both layouts, and 1024 px with the panel open, which is the tightest.
- **`saved.times`** (`lib/app/wide.svelte.ts`) goes up after every mutation that answers. Read it in an `$effect` to ask again for
  something that stays on the screen, like the sidebar's balance.
- **`createClock()`** (`lib/clock.svelte.ts`) is the shared ticking `now`; `formatTimeLeft` /
  `AuctionListRow` / `AuctionStatusChip` are the shared auction list pieces.
- **An `$effect` tracks every `$state` read synchronously inside functions it calls.** An effect
  that calls `load()` which reads `offset` re-runs whenever `offset` changes; wrap the call in
  `untrack` when the effect should only react to its own trigger (`DonationHistoryModal`).
- **Texts on the public pages** (`/`, `/commands`, `/privacy`) are in `packages/i18n/texts/site/`, one file per
  page, never in the `.svelte` file. Add `key = new Text.Text { pt = "..."; en = "..." }`, run `bun run i18n:build`,
  and read it as `data.site.<file>.<key>`. A text with a value in it, like `{count}`, goes through `fill(text, { count })`,
  which fails the type check when a value is missing; `plural` picks between one and other. A component gets its texts as
  a prop typed with `SiteTexts` (`lib/i18n.ts`). The privacy policy is two whole files instead, `lib/privacy/{pt,en}.svelte`:
  change both, and their dates.
- **The home page's "Em breve, na web"** (`soon` in `landing.pkl`) announces the web version without a link to `/beta`. The two screens in it
  are pictures, `lib/landing/art/web-{collection,drawn}-{pt,en}.webp`, with a made-up player. Take them again when those pages change, and
  replace the section and its button with real links when the web version opens.
- **The player guide** (`/guia`) has one file per section in `packages/i18n/texts/guide/`, all of the type in
  `types/Guide.pkl`; the order is in `website/src/lib/guide.ts`. Its numbers are placeholders filled from the constants the
  bot runs on (`packages/database/constants.ts`, `auctionRules.ts`), so changing a constant updates the page. What the
  database holds (copies for a cativeiro, the 10% sale fee) is written by hand, as are the bot messages in the examples (one `text` per language once that command's replies are translated): change
  a rule or one of those messages and the guide needs the same change. A test fails when it mentions a command that doesn't exist.
  The `market` section and the Mercado tab only show while `enableTradeMarket` is on, and `prestige` while `enablePrestige` is (`guia/+page.server.ts`).
- **Every public page renders `<Meta title description preview />`** (`lib/Meta.svelte`): title, description, language links
  and the tags link previews read. The images are drawn by `bun scripts/previews.ts` into `static/previews/`, one per page
  and language, under 300 KB because WhatsApp is reported to drop bigger ones. Apps keep an old preview for days; on Telegram,
  sending the link to @WebpageBot refreshes it.
- **Links between public pages go through `localized('/commands', data.locale)`** (`lib/i18n.ts`), or an English
  reader lands on the Portuguese page. A new public page goes under `routes/[[lang=lang]]/`.
- **Mini App texts** are in `packages/i18n/texts/app/`, one file per tab plus `common.pkl`. A component imports
  `{ t, fill, num, coins, pick }` from `#lib/app/texts.ts` and reads `t.store.title`; numbers go through `num` or `coins`.
  `texts.test.ts` fails when a component has text of its own. The language is the `/idioma` choice, which the layout asks for
  before drawing any tab, then what Telegram reports, then the browser's. `t` and `locale` change at that moment, so read them inside
  components and functions, never in a module-level constant. Names from the
  database (cards, collections, categories, store items) are shown as they are; rarities are translated in `cards.pkl`.
- **The admin is in Portuguese only**, written in its components.
- **Type-checking the website**: `bun run check`. The website stays on TypeScript 6 because
  svelte-check and SvelteKit's type generation need the JS compiler API that 7 dropped (under 7 every
  page's `data` is typed `{}`). A few known errors remain (commandeer decorators, dates typed as
  `Date` that arrive as strings), so compare against a baseline. CI fails on any error in `website/src` outside `routes/admin`.
- **`@opentelemetry/*` and `winston` in `website/package.json` look unused but aren't**: the build
  bundles the DBOS SDK (through `@girae/database`), which loads them at startup. `vite build` passes
  without them and the server then dies, so start `build/index.js` after touching dependencies.
- **"Data source with name app-db is already registered"** in dev means Vite reloaded
  `@girae/database` in the same process: restart the dev server.
- **Never run a second dev server from `website/` with the same `outDir`**: both write
  `.svelte-kit/generated`, and the pages of the first one get swapped (`/admin` showed `/app`).

- **Website tests import the fixtures by path** (`packages/tests`, see `inventoryFavorites.test.ts`):
  adding `@girae/tests` to `website/package.json` makes bun move the `better-auth` packages around in
  the lockfile. That test also shows how to call a `playerProcedure` router with signed init data.

## Hooks: reacting to a domain event without coupling the DB layer to messaging

For behavior that should fire whenever something happens (not whenever a
specific command runs — a card gain happens from `/girar`, `/girar *`,
`/girarauto`, *and* `/trade`), `packages/commandeer/hooks/*.ts` holds
listeners, loaded dynamically at startup by `packages/commandeer/loaders/hooks.ts`'s
`HooksLoader`. Command/hook loading both go through
`packages/commandeer/loaders/`: `base.ts`'s `Loadable` class owns the shared
"`readdirSync` a directory, dynamic `import()` each file" primitive,
`commands.ts`'s `CommandsLoader` uses it for `commands/{all,isAdmin}/*.ts`,
`hooks.ts`'s `HooksLoader` uses it for `hooks/*.ts`, aggregated into a name →
handler map. A hook file is a plain class with one or more `@Hook(eventName)`
static methods (decorator from `@girae/common/hooks`):

```ts
import { Hook } from '@girae/common/hooks'
import type { CardsNewEvent } from '@girae/common/hooks/types'

export default class MyHook {
  @Hook('cards:new')
  static async onCardsNew(event: CardsNewEvent) { /* query the DB, maybe reply() */ }
}
```

- **Events are defined in `packages/common/hooks/types.ts`** (`HookEventMap`,
  one entry per event name) — add a new event there before adding a listener
  for it. `cards:new` (userId, cardId, previousCount, newCount, telegramId,
  displayName, platform, optional completedSubcategories) is fired once per
  distinct card whose owned count went up in one action; `disco:new` is the
  same with an entryId, for albums and singles. Two listeners react to them, each a different shape:
  - `cativeiroNotify.ts` — does its own check (`rarities.cativeiroThreshold`)
    and DMs the player on first crossing. `emitCardsNew` asks which cards crossed once for all of them
    (`CardsDB.reachedCativeiro`): a listener runs once per card and a `/doar *` brings thousands, so it must not
    query for each one. Use this shape when the check only
    matters to the hook itself.
  - `collectionCompletionNotify.ts` — purely reactive, sends a DM per entry
    in `event.completedSubcategories`. The claim itself (is a subcategory
    now fully owned, credit the coins) happens inside whichever `*DB` call
    granted the card (`CardsDB.addUserCard`/`GachaLogic.runBulkDraws`/
    `CardsDB.executeTrade`, via the shared `CardsDB.claimCompletionsForCardsGainBatch`),
    *not* in the hook — because the same command also needs that result
    synchronously to mention the completion inline in its own reply (see the
    "not for anything that needs to block or branch on a reply" rule below).
    Use this shape when a non-hook code path needs the identical result the
    hook reacts to; otherwise prefer `cativeiroNotify.ts`'s self-contained
    shape.
- **Emit from the command layer, never from `@girae/database`** — the same
  layering rule as messaging: `@girae/database` doesn't know about
  `@girae/commandeer` or DBOS. `main/girar.ts`/`cards/girarauto.ts` call
  `emitHook`/`emitCardsNew` (from `../../loaders/hooks`) right after the
  `*DB`/`GachaLogic` call that actually granted the card, using the
  `previousCount`/`newCount` those methods already return.
- **A throwing listener doesn't break the emitting command** — `emitHook`
  catches and logs per-handler, same reasoning as `settleReply()` swallowing
  a permanently failed send. Multiple hook files can listen to the same
  event; each runs independently.
- **Not for anything that needs to block or branch on a reply** — a hook
  handler fires-and-forgets (well, `await`ed by the emitter, but the emitter
  doesn't inspect what it did). If the *command* itself needs to react to an
  outcome, that's normal command logic, not a hook.

## Trade market (Troca universal)

Behind `settings.enableTradeMarket`, off by default. `TradeMarketDB` (`packages/database/tradeMarket.ts`)
owns listings, offers and matches. Nothing is traded until the other player accepts an offer: saying yes to a
match only sends the owner of the listing one. A listing outlives its trades and keeps its other offers, until it expires,
its owner closes it or, when it gives something specific, they run out of it (status `traded`). The limits are in `tradeRules.ts`, which is pure so the mini app can use it; the queries are in `tradeQueries.ts`. The app only writes rows.
Messages, `cards:new` and `disco:new` go out from commandeer's sweep (`services/trade/market.ts`), wherever
the offer was accepted. Anything that deletes or merges a card, an entry or a user has to go through
`tradeCleanup.ts`, or open offers keep pointing at it.

In the app it is the Mercado tab (`MarketTab.svelte`, screens in `components/app/market/`), which also holds the
auctions. With the setting off the same tab is Leilão, as before. To open one of its screens from anywhere else,
set `market.open` (`#lib/app/market.svelte.ts`). The bot links to it with `startapp=trocas` and
`startapp=troca_<offer id>`. Every route in `telegram.trades` except `enabled` refuses while the setting is off.

## Blocking

`BlocksDB` (`packages/database/blocks.ts`, table `user_blocks`). One player blocks, and it holds both ways: no trades, donations, coins or
reputation between them, in the bot and on the site.

- **Lists of players and listings** leave them out through `reachable` in `tradeQueries.ts`. A new query that finds other players uses it, or `isBlocked`.
- **`transferCoins`, `giveReputation` and `sendOffer` refuse by themselves.** `CardsDB.executeTrade` and `DiscotecaDB.executeDonation` don't,
  so whoever calls them checks `BlocksDB.areBlocked` first, and again after a question that waited for an answer.
- **Blocking cancels the offers waiting between the two.**
- **Nobody is told who blocked them.** The refusal (`common.unreachable`) is the same for both sides. Never say more than that.
- `mergeUsers` carries blocks over (`mergeBlocks`), and undoing a merge leaves them with the main account.
- Players see and undo their blocks in `/beta/perfil/configuracoes/bloqueados`. They block
  from a player's page (`/beta/jogador/<id>`) or when reporting.

## Messages and reports

`packages/database/reports.ts`, tables `gift_messages`, `reports` and `report_decisions`; the limits are in `reportRules.ts`.

- **A message goes with a gift, never alone.** `MessagesDB.save` decides whether it goes: it returns null when one blocked the other, when the sender is
  silenced (`users.mutedUntil`) or when who receives turned messages off (`users.receiveMessages`). The gift still goes without it.
  `giftFromSite` calls it. The notice only holds `messageId`, and `MessagesDB.received` gives the text to who received it.
- **Reporting** (`telegram.players.report`) only takes the id of a message the player received, once each, up to `REPORTS_PER_DAY`. The report keeps a copy of the text.
  `reportPlayer` is about a player and has no message: the report keeps a copy of their name and bio, and only one can be open at a time.
- **`/admin/denuncias`** shows one row for each reported player. Staff only see the messages between that player and who reported, and how many people got the
  same text. Keep it that way, since the privacy policy says so. `ReportsDB.decide` answers everything open up to the newest report the page showed,
  so one that arrives meanwhile stays open.
- `ReportsDB.purge` runs at midnight. The periods are also in the privacy policy (`website/src/lib/privacy`), so change both.
- **A ban needs a reason**, which the player reads on the site and in the bot. `users.bannedAt` is empty in bans from before migration `0090`.

## Players on the site

`/beta/jogador/<id>` (`lib/server/player/player.ts`) and `/beta/ranking` (`ranking.ts`).

- **`UsersDB.getVisible` decides whose page opens.** Private, banned, blocked by either and not there all give the same 404. Every procedure in
  `telegram.players` that takes another player's id asks it first, so no answer says who exists. For a list, use `getVisibleAmong`.
- **Gifts go through commandeer** (`askCommandeer({ do: 'gift' })`, `giftFromSite`), all or nothing. When no answer comes the gift may have gone,
  so the page asks the player to check and never tries again by itself. `/rep` isn't a workflow, so the site calls `giveReputation` directly.
- **`Agradecer`** works once for each gift (`NotificationsDB.thank`). Records can't be given on the site yet.
- **Show names with `nameOf`** (`draws.ts`). About 1 in 60 players has a name made only of characters that don't show, and becomes `#id`.
- **Try a new screen with a copy of real players**: 64 letters without a space, stacked accents, 70 thousand cards, 12 million coins, and nothing at all.
- **`landing.css` is loaded here too**, and its class names are global (`.fan`, `.pile`, `.pick`, `.trade`, `.card`). Look there before naming a class.

## Prestige (Prestígio)

Behind `settings.enablePrestige`, off by default; upgrades already bought keep working while it is off. `prestigeRules.ts`
has the prices, levels and points, pure like `tradeRules.ts`; `PrestigeDB` (`packages/database/prestige.ts`) does the rest.

- **Ascending** (`/ascender`) deletes cards, Discoteca items, completion rewards and coins of the account and of everyone in
  `users.connectionId` or `past_connections`, and pays 🌀 to whoever asked. A new table that holds something collected belongs
  in `reset()`; one that is only a preference doesn't. An account with nothing isn't asked, and nothing happens to it.
- The 24 hours the other accounts have to accept are rows (`ascensions`, `ascension_accounts`), not a workflow: a prompt's
  buttons stop working after 1 hour. Every button is a `@Page` whose arg says all it needs. The last yes counts everything
  again with the rows locked, and stops if it pays less than promised or an account came in after the question.
  The result reaches the player through `drainAscensions`, in the same sweep as the trade messages.
  A click is handled outside a workflow, so what sends messages there starts one: `startAscension` is named after the question,
  and a job that runs twice gets the first answer back.
- **Upgrades** are levels on `users`. `drawLimitLevel` is already added to `maxDraws`, `drawRateLevel` is read by
  `decrementUsedDraws`, and the others by `GachaLogic` through `DrawUpgrades`: pass the player's row to `selectCard` and
  `selectSubcategories`, or that draw ignores what they paid for.
- `mergeUsers` refuses to take in an account that ascended (`'ascended'`): splitting a collection over new accounts and merging them
  would get around the square root. So a merge never moves 🌀 or upgrades, only the later `ascendedAt`.

## Events

An event is a row of `categories` with `eventStartsAt` and `eventEndsAt`; staff run it from `/admin/eventos`. `eventRules.ts` has
the state, pure like `tradeRules.ts`; `EventsDB` (`packages/database/events.ts`) does the rest. Its cards come from `/addcard` with
the event's name in the text: `takeEvent` takes it out, and the rest is read as for a normal card, so the collection gets the name of the normal one.

- **Nobody but staff may see an event's cards before it first starts.** That is `eventVisibleFrom`, not `eventStartsAt`: one that
  comes back later has cards players already own. A new query that lists or searches cards, collections or categories for players
  needs `NOT IN ${unrevealedCards()}` (or its siblings in `eventQueries.ts`). Commands with `guards` find them by id and name.
- **A click on the event brings it half of the time** (`GachaLogic.rollOptions`, and `runBulkDraws` for `/girarauto`), otherwise
  one collection from each normal category. So the category of a draw is the one of the chosen collection, not the one clicked.
- **A card can have a theme**, for events with one card per collection, where picking the collection would pick the rarity. It is a tag
  named after a normal category (`/addcard Karina, aespa, Gala de Ano Novo, Lendário, GIRÁSIA`): `/girar` offers the theme, and no longer
  the collections whose cards all have one (`isOffered`). A theme is `isSecondary`, so it is in no list, and only staff see it on a card.
- **Its collections repeat the names of normal ones.** A name always means the normal one, and `subcategories.appearsInId` says in whose
  `/clc` its cards show up. It is filled by name when the collection is created. `getSubcategoryByName` takes the category for the same reason.
- Its cards can be traded, donated and auctioned. They are left out of the store, `/procurase`, `/girar *`, the boost and completion
  rewards, and ascending keeps them and pays nothing for them: use `eventCards` or `isNull(categories.eventStartsAt)`.

## Player sessions

`PlayerSessionsDB` (`packages/database/playerSessions.ts`) keeps website logins in `player_sessions`. The design is
`docs/superpowers/specs/2026-12-28-mini-app-auth-design.md`, and what is still unverified about the providers is next to it.
The code is `website/src/lib/server/player/`:

| Where they play | How it's proved | Sent as |
|---|---|---|
| Telegram Mini App | init-data, no session | `x-tma-init-data` |
| Discord Activity | the SDK's code, exchanged at `/api/player/discord/activity` | `x-player-session`, kept in memory |
| Browser | `/api/player/<provider>/start` and `/callback`, or a code sent by email (next section) | `__Host-girae_player` cookie |

`resolvePlayer` turns any of them into one player or one reason to refuse, and `AuthGate.svelte` has a screen for each.
A new way in is a file in `providers/` that returns `{ platform, platformId }`, its line in `providers/index.ts`, and its
button. Nothing past that changes.

- **A cookie only writes when `Origin` is ours** (`readCredentials`). Don't read the cookie anywhere else for a write:
  SameSite lets sibling subdomains through, and SvelteKit's check skips requests with no content type.
- **A session points at `linked_accounts.id`, never at `users.id`.** That is why `/link` and `/unlink` need no code for it.
  So never delete and insert a `linked_accounts` row to move it: update its `userId`, or that player is logged out.
- **Only the token's hash is stored**, and `create` doesn't make accounts: null means that identity never played.
- **Staff login is separate.** Don't add a player provider to `website/src/lib/server/auth.ts`: `adminProcedure` and `/admin`
  accept any session from it, so every player would be an admin.

## Web accounts

For people without Telegram or Discord. At `/beta/criar` and `/beta/entrar`: nothing on the site or in `/app` links there, and search engines are
told to stay out, but whoever has the address can use it. Closed until the variables in `01-setup.md` are set.
New accounts also need the switch in `/admin/settings` (`settings.enableWebSignUps`, off by default). It doesn't stop anyone who has an account from signing in. `WebAccountsDB` (`packages/database/webAccounts.ts`) has the queries, `webAccountRules.ts` the limits and the risk
levels, `website/src/lib/server/player/web/` the endpoints, and `lib/landing/account/` the page.

First card, email (with a box for being 18 or older, which the server requires too.), code, name, @, then it waits until staff approves it in `/admin/contas`.

- **Before approval there is no `users` row.** `approve` creates the player, with platform `web` and the account's uuid as
  `platformId`. So nothing in the game has to know about pending accounts. Don't create the player earlier.
- **An @ can be taken in two places**: `users.handle`, or `web_accounts.handle` while the account waits. No index covers both, so whatever
  gives one away calls `UsersDB.lockHandle` first and looks in the two. Approving moves it to the player, and refusing frees it.
- **Nobody's @ comes from Telegram or Discord.** Players from there pick their own at `/beta/usuario`, the same screen (`account/Handle.svelte`).
  `/beta/girar`, where every sign-in ends, sends them there once per browser (`girae_at` cookie). After that it's in the settings.
- **Telegram and Discord players check the 18+ box once**, at `/beta/idade`, where `signedIn` sends them before any other page (`users.isAdult`). The bot and
  `/app` don't ask. Sessions with platform `web` skip it, because they checked it when signing up.
- **The photo and "Pode girar." show once**, the first time they get in after being approved (`web_accounts.welcomedAt`).
- **Photos** (`server/player/photo.ts`, also at `/beta/foto` from the settings) are for any player, with the limits in `PHOTO` (`constants.ts`). The browser
  crops, and the server makes the file again from its pixels. `users.ownPhoto` keeps the one from Telegram or Discord from replacing it, so
  whatever writes `avatarUrl` has to respect it. Staff remove one in `/admin/users` or `/admin/denuncias`. When a player is deleted, delete the file too.
  Uploading needs Bun: run the site with `bun --bun run dev` to try it, and point `S3_*` at the playground (`http://localhost:<port>/s3`), not at the real bucket.
- **The server draws and keeps the first card.** The browser gets a picture and a random token. The same device, or a browser
  that looks the same on the same network, gets the same card again. One card can be shown to two people that way, and
  `isCopy` is what stops one of them from taking it from the other.
- **Cookies are random tokens, and the database has only their hashes.** Nothing the browser sends says who someone is.
- **IP, device and browser are kept only as keyed hashes** (`signals.ts`), deleted after `SIGNAL_DAYS`. They are for staff to
  look at. They only set daily limits, and never refuse a person: a phone carrier puts thousands behind one address.
- **Answers don't say whether an email has an account**, and errors go through `guarded`: drizzle's carry the email.
- **The emails** are laid out in `composeMail` (`common/mail.ts`) with tables and inline styles, or Outlook and Gmail break them. Their
  pictures come from `girae.io/mail/`, drawn by `website/scripts/mail.ts`, so they only show once the site is deployed.
- **`web` has no chat.** What `dmUser` can't send is still saved for `/beta/notificacoes`, see "Notifications". A question that needs
  an answer needs buttons there too, as `connectAsk` and `ascendAsk` have.
- After signing in they land on `/beta/girar`, see "Draws on the site". New screens for them go under `/beta`.

## Draws on the site

`/beta/girar` (`website/src/lib/landing/play/`) is for every signed-in player, with the same draws as in the chats.

- **Commandeer makes the draw.** The site puts a job on the `{site}` queue with `askCommandeer` (`common/queue/site.ts`) and waits
  for its result. `SiteDraw` (`services/gacha/siteDraw.ts`) answers it. Nothing else in the website may spend or give anything
  that a chat command also does through a workflow. Reading, and `/daily`, go straight to the database (`lib/server/player/draws.ts`).
- **The rules are in `services/gacha/draw.ts`**, with no messages in it. `/girar`, `/girarauto` and the site all use it, so a new rule goes there.
  `packages/database/daily.ts` is the same for the daily.
- **One open draw per player.** `start` gives back the one that is open, so a refresh, a second tab or two clicks pay once.
- **A job nobody took in 8 seconds is refused**, because the page has given up by then and nobody would see the draw.
- **Category ids come from a page**, so `isKnown` checks them. An event that hasn't started answers like one that doesn't exist.
- **There is no chat.** What a chat would get as a separate message (a finished collection, the wanted card) is in the answer.
- **Import `common/queue/site`, never `common/queue`, in the website**: the other one connects to Redis when it's imported.
- The pages with `play/Frame.svelte` have their own font, Mona Sans (`play/*.woff2`, cut down and renamed as its license asks), and no drawn titles.
  Its top bar stays in place, and up to 1000px wide the sections are in a bar at the bottom. A screen that fills the window uses `min-height: var(--room)`, which leaves both out. It gets the player's picture from `purseOf`, and `faceOf` only lets the hosts they are kept on through.

## Notifications

What the bot says to one player in private is also saved in `notifications`, for everyone, and shown at `/beta/notificacoes`.
Kept 90 days (`NOTICE_DAYS`).

- **"Limpar tudo" deletes**, up to the newest one the player saw. A question still waiting for an answer stays (`NotificationsDB.clear`), so a new kind of question has to be added there.
- **Saving is part of sending.** `dmUser` takes the notice first, then the message. `NoticeData` in `packages/database/notifications.ts`
  has every kind. Whoever reported someone is told what the staff found (`ReportsDB.decide`), and never which punishment. What must not be lost is saved in the same transaction as what it's about, like being outbid (`placeBidTx`).
- **A notice has ids and numbers, never names or text.** `noticesPage` (`website/src/lib/server/player/notices.ts`) looks up names and
  pictures and writes it in the reader's language, so it must also work after the card or the player was deleted. A new kind needs its text in
  `texts/site/notices.pkl`; the type check fails without it.
- **Reading happens in the browser, after the page shows.** The link is preloaded when the mouse is over it, so a GET can't mark anything as read.
- **Questions.** `/conectar` waits in a workflow, so the site answers through `askCommandeer({ do: 'answer' })`. An ascension's answer is
  only a row, so the site calls `PrestigeDB` and the every-minute job tells whoever asked.
- **Live is extra.** Without it the number on the bell changes when a page is opened. With it: the page asks `POST /api/player/live` for a
  ticket (works once, 30 seconds), opens `wss://girae.io/live/websocket` and sends it. `live/` trades it for a key, and once a second asks Postgres about
  every key at once (`live.see`). The page gets `{unread, newest, chats}` and loads the rest from the site.
- **The live service can't read anything.** Its database user (`scripts/liveUser.ts`) only runs the functions of the `live` schema, which
  are in migrations `0086` and `0093`. None takes a player's id. A new function there gets `SECURITY DEFINER`, an empty `search_path`, a `REVOKE` from
  `PUBLIC`, and the block at the end of `0093` that lets the service call it. Don't give the service the bot's `.env`.
- Signing out, a ban, or the switch in `/admin/settings` end the connection within a second.

## Chat (Bate-papo)

Private conversations, and public rooms: one for everybody and one for each category. On by default (`settings.enableChat`, and `enableChatRooms` for
the rooms). Staff can turn either off. It needs the live service, and without it (or `LIVE_URL`) the page is a 404 and
the icon isn't there. The page is `/beta/bate-papo` (`website/src/lib/landing/play/chat/`): `Chat.svelte` has the list, `Room.svelte` one room or conversation.

- **`live.say` (migration `0093`) is the only thing that writes a message**, and it checks every rule in the same step: ban, silence, block, who can write to whom,
  5 new people a day, links, and cards the player has. Its numbers are repeated in `packages/database/chatRules.ts` for the page. To change a
  rule, a new migration replaces the function. `chat_has_link` and `hasLink` are the same rule twice, and a test compares them.
- **How a message goes**: page, live service, `live.say`, and from there to every page in the room. What pages can send is described in `live/lib/girae_live/page.ex`.
  The page makes a `ref` for each message, so sending it again after a bad connection doesn't make a second one. `ChatDB` and `telegram.chat` only read,
  open and answer, and pages use them again after reconnecting.
- **Speed is limited in the live service** (`limits.ex`, with Hammer): 5 in a row, then one every 3 seconds, for the player and not the tab. Keep the `:atomic`
  backend, because with `:ets` two tabs at the same moment both go through.
- **The first message to someone is a request.** Up to 3 go before an answer. Whoever is declined gets the same answers as someone still waiting: never let them tell the two apart.
- **The page asks for what it missed**: each time the service answers `{"room"}`, `Room.svelte` loads the last page of messages and sends what was still waiting, with the same `ref`.
  Conversations and rooms share one connection with the bell (`live.svelte.ts`), and a page is in one room at a time.
- **The service never tells a page something the player shouldn't learn.** How many people are there is only for public rooms (`counted`), since in a
  private one it would say that a request was opened. `without` (who blocked whom) comes with each message and is taken out before it goes to pages.
- **Older messages load by scrolling up**: the button above them presses itself when it gets near (`onnear`), and stays for when that fails.
- **`chats` counts messages, not conversations**, so a second message from the same person also moves the list.
- **A trade post is only a message.** "Propor troca" goes to `/beta/mercado?jogador=…&quer=…&dou=…`, which puts in the trade what both still have up for trade.
- **Typing** is told by the live service and never saved. The page repeats `typing` every 3 seconds, and the service says `stopped` after a message, after leaving, or 6 seconds after
  the last one. `live.typing` keeps quiet about a request nobody accepted, for the same reason as above. A page also takes the name down by itself after 10 seconds, in case the service stopped.
- **`chat_can_read` decides who reads a room**, and everything asks it. A block hides both sides, including in public rooms, where the service filters by itself.
- **The staff only see a private conversation through a report**, with up to 10 messages before and after the reported one. A ban takes the person's messages out of the public rooms.
- Messages are kept for 90 days, or until the report about them is answered. An event's room is open only while the event is.
- **Never put what someone wrote in a log.** A crash prints what it was holding, which is why `live.say` is read as text and decoded in our code.
- With a second copy of the live service, each would only tell its own pages. See the `ponytail:` note in `page.ex`.

## Cards on the site

`/beta/cards` (the wall of collections, search, wishes, folders, duplicates), `/beta/cards/344` (a collection), `/beta/card/12` (a card) and
`/beta/cards/pasta/3`. In an address a `d` before the number means the Discoteca, because its ids repeat the cards' (`play/keys.ts`).

- **`lib/server/player/shelf.ts` only reads.** Changes go through the same `telegram.*` routes as `/app`, and then `play/act.svelte.ts` reads the
  page again. So a rule about cards goes in the database layer or in those routes, never in a page.
- **What to show is in the address** (`ver`, `categoria`, `q`, `completas`, `faltam`, `pagina`), and every list has numbered pages.
- **On the wall and inside a collection, a missing card is only its name.** Its picture isn't sent to the browser. Search, wishes and the card's own
  page do have it, like `/card` in the chats.
- **Lists use small pictures**: `/api/thumb/<file>.webp` (`lib/server/thumbs.ts`) makes a 360 px copy the first time and keeps it in the temp folder.
  It only accepts names of card pictures from our CDN. Use `<Picture small>`.
- **`<Picture rarity={…}>` draws the medal**, and the burst in its color when a link or button around it is pointed at. It takes the rarity's name as in the database.
  Pass it wherever someone looks at or picks a card, trades above all. Leave it out of covers and decoration, and while Girar's reel spins: it would tell the result.
- Every page under `/beta` that needs a player starts with `signedIn` (`lib/server/player/page.ts`).
- Buttons for what can't be undone, or signs the player out, are red: `btn red` here, `btn-danger` in `/admin`, `bg-red-600!` in `/app`.

## Store on the site

`/beta/loja` (packs, legendaries, and a way into each section) and `/beta/loja/{fundos,stickers,visuais}` (`STORE` in `play/keys.ts`).

- **`lib/server/player/store.ts` only reads**, and `/app` uses its prices and showcase too. Buying goes through `telegram.store` and `telegram.storefront`.
- **A pack is bought with the `tierIndex` the player saw.** The packs get dearer, so without it a second tab could charge more than was confirmed.
- **What is for sale is previewed with `store.preview`**, which puts the generator's notice on the player's own profile. What they already have uses
  `inventory.render`, without the notice, because it says to go on and buy.
- **The cards beside the pack are random pictures** (`StorefrontDB.randomPictures`), without names or ids, and never of an event.
- A computer only shows the pack on sale. A phone also lists the day's five.
- **`storefront_purchases` is emptied at each refresh**, every 6 hours, so it says nothing about how much legendaries sell.
- On a computer the legendaries come first, on a phone (820px) the packs do. It's the same markup.

## Market on the site

`/beta/mercado` (what fits the player), `/propostas`, `/anuncios`, `/leiloes` and `/anunciar` (`MARKET_TABS` in `play/keys.ts`), in `play/market/`.

- **`lib/server/player/market.ts` only reads.** Changes go through `telegram.trades` and `telegram.auctions`, as in `/app`.
- **What is open is in the address**: `?anuncio=` or `?jogador=` with `&quer=<key>` puts a trade together, `?quer=` alone is who has the item,
  `propostas?proposta=` is an offer (`&mudar=` answers it with another), `leiloes?leilao=` is an auction. Notices link there.
- **`quer` goes through `itemPage`**, so an item of an event nobody has seen yet isn't there.
- **`TradeBrowseDB.getWished` is one row for each wishlist item**, not for each listing. An item in several listings comes from the best one.
- **A yes to a bot's suggestion (`kind: 'match'`) only sends an offer**, so only a real offer asks to confirm.
- **What the player gives can be anything they own**, and offering it marks it as tradable. Most players have nothing marked, so the picker skips the lists
  that are empty until it gets to everything they have.
- On a phone the list to pick from is a screen over the trade, in `page.state.picking`, so the phone's back button closes it (`market/pick.ts`).
- **A new listing asks for anything on the wishlist and gives anything on the trade list**, until something is picked on that side. What is
  picked on a side goes together. The site makes no second option ("ou"), but shows the ones made in `/app`.
- **"Comprar agora" is a bid of `capPrice`**, which ends the auction. The bot and `/app` call it the teto.
- An open auction is read again every 15 seconds. No player's id goes to the page with it.
- While `enableTradeMarket` is off there are only the auctions.

### Prestige on the site

`/beta/loja/prestigio` (upgrades and designs) and `/beta/loja/prestigio/ascender`. Both go back to the store while prestige is off.

- **`ascensionOf` (`lib/server/player/prestige.ts`) says which step the player is at**: `can`, `no`, `waiting` or `done`. It is read from the
  database each time, never kept in the browser, so a refresh, another tab or an answer in the bot all show the same.
- **Ascending goes through commandeer** (`askCommandeer({ do: 'ascend' })`, `ascendFromSite`), because the other accounts get a message.
  A job nobody took in 8 seconds does nothing: the player was told it failed. Cancelling is only a row, so the site calls `PrestigeDB`.
- **It is the same request as `/ascender`'s**, so one side can answer what the other asked. The one difference: a message that can't be
  delivered cancels a request made in the bot, and not one made on the site.
- **`promised` is what the player saw when the confirmation opened.** If it would pay less by then, nothing happens and the page shows the new numbers.

## What protects the site

- **`lib/server/guard.ts`** goes around every request: security headers, nobody but `/app` inside another site, and at most 50 calls in one tRPC request.
- **An unexpected error says only `internal`** (`t.ts`). Its text can be a whole query, so it goes to the log, without the values. Throw a `TRPCError`
  without a `cause` for anything the page has to know about.
- **Every route in `trpc/routes/` is `adminProcedure`, and every one in `telegram/` is `playerProcedure`.** `playerAuth.test.ts` tries all of them signed out and as a player.
- **What makes the generator draw is `pictureProcedure`**: 60 a minute for each player, because the bot waits for the same generator.
- `+layout.server.ts` in `/admin` only sends people to the sign-in page. What keeps the data safe is that each page loads it with `createCaller`.

## Profile on the site

`/beta/perfil` (the page, favorites, the card and completed collections), `/beta/perfil/editar`, and `/beta/perfil/configuracoes` for what
belongs to the account (privacy, alerts, language, signing out). The profile itself has nothing only its owner should see, except the buttons to those two.

- **The page and the card are two things.** The card is the picture the bot sends (`renderProfile`, the `equiped*` columns). The page has its own wallpaper, color,
  lettering and stickers, all in `userProfiles.pageStyle` (`packages/database/pageStyle.ts`). They share the bio and the favorites.
- **`lib/server/player/profile.ts` only reads.** Saving goes through `telegram.inventory` (`savePage` for the page), `telegram.cards.setFavorite` and `telegram.notices.setAlerts`.
- **Whether an item is still owned is checked on every read** (`pageOf`), so a refund or a merge has nothing to clean in `pageStyle`.
- **Stickers are placed in % of a part**: `panel` (the box with the name) or `wall` (the rest). Both keep their shape on every screen. A phone puts
  `wall` above `panel` and cuts the wallpaper as a computer does there, so stickers stay on the same spot of the picture: the sizes in the phone's part of
  `PageTop.svelte` come from the ones above it, and change together. `PageTop.svelte` draws it for the page and the editor. The sticker with id `card` is the favorite card, and the page then leaves it out of Favoritos.
- **The editor only sends what was touched.** `edits` is kept apart from what the server has, so saving doesn't undo what changed in a chat meanwhile. It survives
  going from one tab to another, because only the query changes. The preview does the same with the favorite card, which a player may no longer own.
- **`DEFAULT_BIO` is shown as no bio**: most players have it, and it's about a command. The card still has it, as in the chats.
- **`girae.io/@name` is the same page for anyone** (`publicPage`, `[at=handle]`). The name is `users.handle`; `users.username` is Telegram's and has nothing to do with it.
  A private player, a banned one and a name nobody has all answer the same 404. What `publicPage` returns goes to everyone, so its test lists every key.
- **The rules for a name are in `handleRules.ts`** and the shape is also a check in the database: lower case, no accents, one change every 30 days.
  `mergeUsers` keeps main's name, or takes the other's if main has none. Undoing a merge gives none back.
- A new thing to edit goes in `saved` (`editorPage`), in the preview, in `save`, and in `editor.what` of `texts/site/profile.pkl`.
- The letterings are in `play/fonts/`, with their licenses, and `play/fonts.ts` says how wide each one is, so that long names fit.
- Class names in `play/` can clash with the home page's `landing.css` (`.stage`, `.wall`, `.frame`, `.card`…), which `/beta` also loads.
- `Picker.svelte` is the box to choose one thing from a long list. Prestígio uses it too.

## Pastas

`FoldersDB` (`packages/database/folders.ts`) keeps players' own lists of cards or discoteca entries. The limits and
the name rules are in `folderRules.ts`, pure like `tradeRules.ts`, because the bot and the mini app both check them.
Every change takes the owner's id in the query itself, so a folder id from a request is never enough to edit one.
Merging a card has to go through `replaceCardInFolders`, and merging users through `renameClashingFolders`.
A folder's text is written by a player: send it through `playerMarkdown` in a reply and `playerHtml` on a page
(`packages/common/utilities/markdown.ts`), never as it is.

In the app they are a view of `ShelfView.svelte`, with the screens in `components/app/folders/`. `startapp=pastas` opens it.

## `services/` layout

`packages/commandeer/services/` is split by domain: `cards/`, `vanity/`,
`gacha/`, `users/`, `auctions/` hold logic specific to that domain (e.g.
`services/cards/cativeiro.ts`, `services/vanity/vanityWizard.ts`,
`services/gacha/girarClaim.ts`, `services/auctions/notifications.ts` — see
`04-dbos.md`'s "Scheduled workflows" section for the notification-outbox
pattern this one implements). Cross-command helpers sit beside them: `users/dm.ts`'s `dmUser` (save a notice and DM a user on
whichever platform they're linked on - use it, don't re-loop over platforms) and
`donations/shared.ts` (`resolveDonationParties`/`confirmByAuthor` for the `/doar` family,
`reportTransferFailure` for any donation/trade that fails unexpectedly - never echo
`e.message` to the chat, drizzle errors carry the SQL and parameters). Framework-core files that every domain
depends on — `commandArguments.ts`, `commands.ts`, `guards.ts`,
`syntheticCtx.ts`, `botInfo.ts`, `supportChannel.ts` — stay flat at
`services/` root rather than being forced into one domain folder. When adding
a new service, put it under the matching domain subfolder; only add a new
subfolder for a genuinely new domain, not a one-off file.

## The economy

Coins live in `users.coins`. Everything the bot itself holds is in the single `economy` row, and all of it goes
through `EconomyDB` (`packages/database/economy.ts`).

**Where coins come from.** `/daily`, selling cards or Discoteca items, completion prizes and promo codes create new
coins (staff can with `/dar` too). `/pix` only moves them between players, and the treasury never sees it.

**Where they go.** A purchase moves the price from the player to the treasury (`economy.treasuryBalance`) and adds it
to `users.treasuryContributed`: wallpapers, stickers, draw packages, the store's legendary cards, and the
donation-revert penalty. Auctions work differently. The bid leaves the bidder's balance right away, comes back if
someone outbids them, and at the end the seller gets it minus `auctionSaleFeeRate`, which goes to the treasury.
`/tirar` destroys coins.

| You want to | Use |
|---|---|
| charge for something | `EconomyDB.deductCoinsToTreasury(client, userId, amount)`, or `UsersDB.spendCoins` outside a transaction |
| undo that charge | `EconomyDB.refundCoinsFromTreasury` |
| move coins between players | `UsersDB.transferCoins` |
| give coins out of nowhere | `UsersDB.addCoins` |
| pay a prize the bot can run out of | `EconomyDB.spendFromAllocation(client, id, amount)`, then credit the player in the same transaction |

**Two rates, changed by staff in `/admin/economy`.** `inflationRate` multiplies store prices (`applyInflation`) and
`incomeInflationRate` multiplies what players earn (`applyIncomeInflation`). Show the price after the rate. A reward
paid from a portion is a fixed amount and takes neither.

**Portions of the treasury.** `treasury_allocations` reserves part of the income for one purpose: `rifa` (nothing
spends it yet) and `procurase`, which pays `/procurase`. `syncAllocations` runs hourly and gives each portion its
percentage of what the treasury grew since `lastSyncedTreasuryBalance`. A portion is still inside
`treasuryBalance`, so spending lowers the portion, the treasury and that watermark together. Lower only the first
two and the next income up to that amount is never split. `spendFromAllocation` returns `false` when the portion
can't pay: tell the player and take nothing from them. `WantedDB.handIn` (`packages/database/wanted.ts`) is the
example to copy.

To add a portion: a value in `AllocationId` (`schemas/economy.ts`), then a migration that recreates the enum type and
inserts the row. Postgres can't use a value added with `ALTER TYPE ... ADD VALUE` in the same transaction, and
migrations run in one; see `drizzle/0067_wanted_card.sql`. All percentages together can't pass 100.

## Redis / DragonflyDB usage

Not just a BullMQ backend — also used directly for:

- Pending workflow state: `workflow:{workflowID}` hash (button flows, 1h
  TTL), `pendingText:{chatId}:{authorId}` (free-text capture)
- Ad-hoc negotiation state for multi-actor flows that don't map cleanly onto
  a single workflow's closure (e.g. `/trade`'s `trade:state:{workflowID}`;
  `/tradedisco` is a separate instance of the same pattern with its own
  `tradedisco:state:{workflowID}` prefix
  — the two negotiation systems don't share keys, so a user can be
  mid-negotiation on both at once)
- Short-lived one-time codes (`/link`'s account-merge code)
- Locks (`girar:active:{telegramId}:{chatId}` — prevents double-`/girar`
  races — and `trade:lock:`/`tradedisco:lock:{telegramId}`). All go through
  `services/workflowLock.ts`: the value names the workflow holding the lock, a
  lock whose workflow is over is taken over, and only its holder releases it
- Query result caching: `packages/common/cache/` (`kv.ts` — generic
  get/set/del wrapper around `rawClient`; `users.ts` — the `(platform,
  platformId) → userId` mapping, by far the most frequently re-resolved
  lookup in the system). `@girae/database` intentionally doesn't depend on
  `@girae/common`, so this caching lives in `common`, wrapping calls to
  `UsersDB`'s plain (uncached) methods — never inside `@girae/database`
  itself. Only the id is cached, never the row (coins/isAdmin/etc. always
  come from a fresh read on every call). Whatever writes `linkedAccounts`
  must invalidate: `UsersDB.mergeUsers` repoints another user's linked
  accounts onto the merge target, so its caller (`/link`'s `redeemCode`)
  captures the secondary user's platform ids *before* the merge and calls
  `invalidateCachedUserId` on each *after* — `mergeUsers` itself can't do
  this, since it lives in `@girae/database` and has no path to `common`'s
  cache. `/unlink` (`commands/admin/unlink.ts`) is the reverse case: it
  repoints those same `linkedAccounts` rows back off of the merged account,
  so it invalidates the same way, using the `{platform, platformId}` pairs
  `UsersDB.undoLastMergeForUser` returns in `movedLinkedAccounts` (it knows
  which ones actually moved — some may not have, see `06-prod-operations.md`).

## Storage & third-party services (all optional locally, all fail safe)

| Service | Used for | What happens if unconfigured |
|---|---|---|
| **S3-compatible storage** (`packages/commandeer/services/storage.ts`, `Bun.S3Client`) | Re-hosting Telegram avatar photos, uploading card/vanity/generated images | Upload calls throw/reject; callers already treat a missing image as "render without a photo," nothing crashes command logic |
| **Ditto** (`packages/common/ditto.ts`, `DITTO_URL`) | Generating the actual profile/card/trade/wishlist preview images shown in replies | Every Ditto call (`generateProfileImage`, etc.) returns `null` immediately if `DITTO_URL` is unset — no network call attempted |

`generateWishlistImage`/`DittoWishlistCard.imageUrl` accepts a cativeiro custom **video** URL directly, same as a photo URL — Ditto derives the preview frame on its side. Don't add local video-frame-extraction for this; `ffmpeg` exists in the runtime image (see the Apple Music row below) for Discoteca's preview-audio tagging only, not for this. This is what `/cativeiros` and `/perfil`'s favorite-card image (`packages/common/profileData.ts`) both rely on to show a user's cativeiro customization (`userCards.customMediaUrl`, preferred over the card's default `imageUrl` when set) whether it's a photo or a video.
Pictures are cut to the shape of a card unless sent with `square: true` (per item in a list, once for a whole trade). Set it for albums and singles; one list can mix both.

**Sending generated images**: the generator and the answerer share a volume in production. `findGeneratedMedia` (`packages/answerer/platforms/generatedMedia.ts`) turns a `/results/<file>` URL into the Telegram `file_id` of an earlier send (kept in Redis for 10 minutes) or the file on disk, and `sendMedia` uploads it. Telegram takes over a second to download the same image by URL and sometimes gives up. Uploaded videos carry their width and height (`videoSize`), because Telegram doesn't look inside big ones and shows them as a square. The generator answers the same request with the same image for 10 minutes; any change to the data makes a new one, so profile edits show at once. Don't add another cache on top.

**Profile designs**: each one is a `store_items` row of type `profile`, whose `theme` is the generator's name for it. Players own it through `bought_items` and wear it through `userProfiles.equipedProfileId`, where null is the default design (`default_profile`, not an item). `buildProfileData` returns the theme and `generateProfileImage` moves it to the top of the request, trying `default_profile` once if that design fails.
- The ones with a `prestigePrice` (Edgy, Estrada, Ausente, Letreiro, Frase) are bought with `PrestigeDB.buyDesign`, which takes the price the player saw because staff can change it, never show up in the coin store and can't be refunded. The others (Ficha, Índice, Galeria, Online, Conversa) work like wallpapers.
- Going back to the default can't depend on the Mini App or on owning anything: Inventário > Visuais, or `/profile design`, whose buttons are `equip` with `profile:<item id>`, 0 being the default.
- Edgy (`flip3d_profile`) is the only one that moves, so it answers with an `.mp4` even with `music.video: false`: anything that needs a picture has to pass `still: true`. It is also the only one that draws `profileBackgroundColor` (`#RRGGBB`, null is white). No design but the default shows moving covers.
- Estrada (`estrada_profile`) changes at night. `generateProfileImage` sends `night` with the data, because the generator reuses the video of an equal request and would play the day at night. The car itself is a 3D render the generator only tints: the scene and how to render it again are in the generator's `assets/images/estrada/README.md`.
- **To add one**: the theme in the generator (deployed first), its name in `PROFILE_THEMES`, a sample in `website/static/designs/`, and a migration with the row, as in `drizzle/0078_profile_designs.sql`. Set `announcedAt`, or the bot may announce it as a new store item.
- `userProfiles.ownsEdgy` and `profileTheme` are what Edgy used before. Only the undo of old merges reads them, from the audit log, so the columns can be dropped in the next release.

**Music on `/profile`**: `buildProfileMusic` (`packages/commandeer/services/discoteca/profileMusic.ts`) turns the favorite album/song into the optional `music` field of `generateProfileImage`. Which cover and name to show is decided in `pickProfileMusic` (`packages/common/profileMusic.ts`), shared with the Mini App; commandeer only adds the sound and video. On Telegram the generator may then answer with an `.mp4` instead of an image, or fall back to the still image by itself (dead cover, too slow), so look at the returned URL's extension, never assume. Three rules:
- Previews leave `music` out unless asked (`renderProfile`'s `favorites`): with `/profile album on` the cover hides the sticker being previewed. Only the Mini App's Inventário > Perfil section asks, as a still picture.
- Stored song previews are `file://scratch/...` on the bot's own disk, which the generator can't read. Send `getPreviewUrl()` (Apple's public address, one day in Dragonfly) instead.
- The first render of a moving cover takes seconds, so `prepareProfileCover` starts it when someone picks an album or switches layouts (the Mini App's `saveProfile` does the same through `renderProfile`). Un-awaited on purpose.

| **Mistral** (`packages/common/mistral.ts`, `@mistralai/mistralai`) | `/addcard`'s AI-assisted field inference from a photo | Inference calls fail; the addcard wizard still works, just without auto-filled suggestions |
| **Apple Music** (`packages/services/apple-music/`, via `@syncfm/applemusic-api`) | Discoteca entry search, metadata, and preview audio for `/addalbum`/`/addsingle` (Phase 3) | Unofficial, zero-config scraped-session client — no API key to manage. Every wrapper catches its own errors (`searchAlbums`/`searchSongs` → `[]`, `getAlbum`/`getSong`/`getOrProcessPreview`/`getPreviewUrl` → `null`), so a client or network failure degrades to "no results" rather than crashing command logic |
| **OIDC** (website admin login only, `better-auth` + `genericOAuth` plugin) | Staff login to `/admin` | Not relevant to bot commands at all — regular bot users never touch this. The provider needs `<ORIGIN>/api/auth/callback/oidc` registered as a return address |
| **Cloudflare Web Analytics** (website only) | Basic pageview analytics, set up in Cloudflare and not in this repo | Not relevant to bot commands; worth knowing about if asked what user data is collected |

## Platform abstraction

Everything past the inbounders operates on `Message`/`IncomingCommand`
(`packages/common/commands/types/messaging.ts`) — a shared shape with a
`platform: 'telegram' | 'discord' | 'none'` field. `'none'` is a genuine
test-only no-op platform (see `03-commands.md`'s testing section) — never
used for a real inbound message. A user's identity is unified across
platforms via `linked_accounts` (`platform`, `platformId`) → one `users.id`;
`/link` (`packages/commandeer/commands/main/link.ts`) merges two
platform identities into one account.

Command handlers should read `ctx.message.platform` only when a behavior
is genuinely platform-specific (e.g. `mention()` builds a different string
for Telegram vs Discord) — the default assumption is that a command works
identically on both platforms without checking `platform` at all.

What Discord lacks is made up for before or after the command runs:

- Fields instead of typed text: `readOptions` puts them in `ctx.args` in the command's own order.
- No replying with a slash command: a `pessoa` field fills `replyTo`, and an `arquivo` field fills `photoUrl`.
- Limits (5 rows of 5 buttons, 4096 characters, 20 MB files, no video in an embed): the answerer adapts the message.
- `/trade` goes on in the DM, which `/start trade` opens from a button in the server.

**A link to the Mini App is `appLink(platform, screen)`** (`services/botInfo.ts`), with the platform of whoever reads it,
never a `t.me` address by hand. Show a button only when `hasApp(platform)`.

**Replying somewhere other than where the trigger came from**:
`packages/commandeer/services/syntheticCtx.ts` builds a synthetic
`IncomingCommand` for exactly this — `sideCtx(base, telegramId, name, chatId,
threadId?)` swaps chat/author onto an existing `ctx` (a `/trade` negotiation
DM, a staff review topic), keeping everything else (notably `platform`)
inherited from `base`; `buildCtx(platform, telegramId, name, chatId,
threadId?)` builds one from scratch with an explicit `platform`, for the two
cases with no `base` ctx at all — a `@QuickView` handler (never receives
one) and forwarding to a chat whose platform isn't the triggering user's own
(e.g. a Telegram-only staff topic, regardless of which platform the
triggering user is on). Both just feed `reply()`; see `04-dbos.md`'s "Real
platform DMs" section for why this works without a "send to anyone"
primitive.
