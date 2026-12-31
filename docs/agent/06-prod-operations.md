# Prod operations

Things that come up when asked to investigate or fix something against *live*
prod data, not local dev — connecting to the real Postgres/Dragonfly, undoing
an accidental card transfer, and detecting the recurring card-catalog
scraping attack. All of this is against real user data; read this whole file
before touching prod, not just the section that looks relevant.

## Connecting

Prod connection details aren't checked into this repo (correctly — get them
from whoever owns the deployment, not from here) and aren't the same as the
local docker Postgres/Redis `01-setup.md` describes. When given prod access:

- Confirm which environment a hostname actually points at before trusting its
  name — a host called "dev" has been repurposed as prod before here. Check
  row counts / recent activity, don't assume from the name.
- Prod's DBOS system database is a separate database on the same Postgres
  instance (not necessarily named `..._dbos_sys` the way local dev's is) —
  `\l` to find it, then `\dt dbos.*` for its tables. `workflow_status.name` is
  the command's registered workflow name (often just `"execute"`, not the
  command name), so match by `workflow_inputs`/`workflow_status.inputs`
  content (author/target platform IDs, command args), not by `name`.
- To find what is slow: `pg_stat_statements` has the queries (once Postgres restarts with it loaded), and
  `dbos.operation_outputs` in the DBOS database has the start and end of every step of the last three days, by
  `function_name`. Many rows of the same step in one workflow means a query per item.
- Treat every session as read-only until a specific write is confirmed. Query
  first, mutate only once you can point at the exact row(s) and have shown
  the plan to whoever asked.

## Reverting an accidental card transfer (`/doar`, `/trade`)

**The bot has admin commands for this now — try those before doing any of
this by hand.** `/doacoes @usuário [página]`
(`packages/commandeer/commands/admin/doacoes.ts`, `isAdmin`-guarded) lists a
user's donation history (10 per page, plain numeric page argument, not
button-based - see the comment in that file for why), each entry showing its
audit log `#id` and, if already reverted, who did it and when. Feed that id
to `/doacaocancelar <ID da doação>`
(`packages/commandeer/commands/admin/doacaocancelar.ts`) to actually revert
it. The admin panel's donation-history modal (`Ver histórico de doações` on
a user, `website/src/lib/components/DonationHistoryModal.svelte`) shows the
same thing read-only, if OIDC happens to be working wherever you are — but
`/doacoes` doesn't depend on that, so treat it as the primary way to find an
id. Neither surface can trigger a revert by itself, deliberately — see "Why
bot commands and not a website button" below.

The command calls `AuditDB.revertDonation` (`packages/database/audit.ts`),
which automates most of what this section used to require doing manually: it
claim-locks the audit log row (`revertedAt`/`revertedByAdminId`, so a
donation can't be reverted twice), takes back each donated card unit from the
recipient if they still have it, and — this is the part manual SQL can't
do — if they *don't* still have a given unit, it applies a fallback penalty
instead of just failing: takes one draw, then
`DONATION_REVERT_PENALTY_COINS` (1000) coins to the treasury, then one card
of the same rarity from the recipient's own collection, in that order. The
donor gets a copy of the originally-donated card back regardless of which
fallback paid for it. If every fallback is exhausted for even one unit, the
whole revert rolls back atomically (nothing partially changes) and the
command replies naming which card it couldn't cover — at that point you're
into genuinely manual territory, see below. This also means
`card.doar`/`card.doarclc` metadata now stores `cards: [{cardId, count}]`
(exact per-card quantity), not just distinct `cardIds` — the caveat below
only applies to rows logged before this shipped.

**Why bot commands and not a website button**: the admin panel
(`/admin`) authenticates staff via OIDC (`better-auth` + `genericOAuth`),
which has no local-dev bypass the way the Mini App's
`BYPASS_TELEGRAM_AUTH_DO_NOT_USE_THIS_IN_PROD_PRETTY_PLEASE` does — so a
website-triggered mutation here couldn't be tested end-to-end without a real
OIDC provider wired up. `AuditDB.revertDonation` took an admin's website
login (email) as the "who reverted this" identity at first; that got
reworked to take a bot `users.id` instead once the trigger moved to a
command, so `audit_logs.revertedByAdminId` is a real FK to `users` now, not
free text.

**Only `/doar`/`/doarclc`/`/doarcat` write an audit log entry** (`audit_logs.action =
'card.doar'`/`'card.doarclc'` — donor is `actorUserId`). `/trade`
(two-sided) does not audit-log at all today and has no revert button; if
asked to revert a `/trade`, you'll need to reconstruct it from DBOS
`workflow_inputs` (see below) since there's no audit trail to start from —
say so up front rather than assuming one exists.

**Discoteca (album/single) donations have the identical setup under a
separate namespace.** `/doardisco`/`/doarclcdisco` log
`discoteca.doar`/`discoteca.doarclc` (metadata: `{recipientUserId, entries:
[{entryId, count}], artistId?}` — `artistId` only on the `doarclcdisco`
"whole discography" case, the Discoteca analog of `subcategoryId`).
`/doacoesdisco @usuário [@usuário2 [página]]` and `/doacaocancelardisco <ID>`
(`packages/commandeer/commands/discoteca/doacoesdisco.ts`,
`doacaocancelardisco.ts`) are exact mirrors of `/doacoes`/`/doacaocancelar`,
backed by `AuditDB.getDiscotecaDonationHistory`/`revertDiscotecaDonation` —
same claim-lock, same draw→coins→same-rarity-item fallback chain (reusing
`UsersDB.tryConsumeDrawAsPenaltyWithClient`/`DONATION_REVERT_PENALTY_COINS`,
so the coin penalty amount and the draw pool are shared with card reverts).
The two systems are otherwise completely separate: a card donation's audit
log id and a Discoteca donation's audit log id can collide (auto-increment
across the whole `audit_logs` table) but `/doacaocancelar` and
`/doacaocancelardisco` each only ever match their own action names, so
feeding one command's id to the other just replies "not found," never
touches the wrong row.

**Caveat on legacy `card.doar` rows logged before per-card quantity
shipped**: their metadata only has `cardIds` — *distinct* card IDs, with
duplicates from a quantity >1 collapsed to one entry. `AuditDB.revertDonation`
treats each of those as a single unit (1x), which under-reverts a
quantity>1 donation from before this fix. It also silently drops any card
the donor didn't have enough of at confirm time (`doar.ts`'s `skippedIds`) —
those were never actually transferred, don't revert them. Neither the
count-per-card nor which requested IDs got skipped is recoverable from a
legacy audit log alone.

**To get exact per-card quantities for a legacy row**, cross-reference DBOS
`dbos.workflow_status.inputs` for the matching `execute`/`doar` workflow
(match by donor/recipient Telegram IDs from `linked_accounts` and a
timestamp close to the audit log's `createdAt` — the confirm-button click
lands a few seconds after the workflow starts). The raw command args (e.g.
`/doar 528 4 4 30 ...`) is the actual token list the user typed, duplicates
and all — count occurrences yourself, then subtract any ID that's in the
typed list but missing from the audit log's `cardIds` (that's a skipped one).

**When the command's fallback chain isn't what you want** — e.g. the
recipient shouldn't be penalized at all because the mistake wasn't theirs,
or you need to revert a legacy under-counted row exactly — fall back to a
manual reversal. Same checks as the automated path had to account for,
spelled out here because you're now doing them by hand:
1. Does the recipient still hold at least the quantity you intend to take
   back of every card? If they've since spent/re-traded some, decide
   consciously whether to under-revert or make the donor whole some other
   way — don't silently short-change either side.
2. Does either side have `customEmoji`/`customMediaUrl` set on the affected
   `user_cards` rows? If the recipient's count would need to be preserved
   above the card's `rarities.cativeiroThreshold` for the reversal not to
   clear their own customization on an *unrelated* higher-count card, check
   first — this mirrors `CardsDB.executeTrade`'s `takeCards()` clearing logic
   (`docs/agent/02-architecture.md` doesn't cover this, see `cards.ts`).
3. Would giving the cards back complete a subcategory for the original owner
   that they hadn't already completed? `subcategoryCompletionRewards` has a
   unique `(userId, subcategoryId)` constraint, so a duplicate claim can't
   double-pay — but a *new* completion should pay out, and a raw hand-written
   reversal query won't fire that reward on its own. Check first: is there a
   subcategory where the owner would now hold every card, and it isn't
   already in `subcategoryCompletionRewards` for them? If none, a plain
   `user_cards` count swap is safe and complete.

**Write the reversal as raw SQL in one transaction** (this codebase's
convention for any prod write — no throwaway TS/JS scripts), mirroring what
`executeTrade` would have done: decrement the recipient's `count`, delete the
row if it hits 0, upsert (`INSERT ... ON CONFLICT DO UPDATE SET count =
user_cards.count + EXCLUDED.count`) the original owner's row back up. Back up
the affected `user_cards` rows (`\copy ... TO 'backup.csv' WITH CSV HEADER`)
before running it. Log the reversal itself to `audit_logs` (action
`card.doar.revert`, metadata pointing at the original audit log id — same
action name `AuditDB.revertDonation` itself uses, so it shows up
consistently either way) so there's a trail explaining why the counts moved
without a matching `/doar` in the bot's own command history. If you also
need to mark the original row so `/doacaocancelar` won't try to revert it
again, set `revertedAt`/`revertedByAdminId` on it in the same transaction —
`revertedByAdminId` is a real FK to `users.id`, so use whichever admin's row
is doing this manual fix, not a placeholder.

## Reverting an accidental account merge (`/link`, `/unlink`)

`/link` only runs in a private chat on Telegram (a code posted in a group could be redeemed by anyone in it), and the code is drawn from a CSPRNG.

`/link` doesn't just attach a second platform to an account — it fully
merges two `users` rows into one (`UsersDB.mergeUsers`): coins and
reputation are summed, cards/wishlist/bought items are moved over, and the
secondary account's row is deleted outright. The common mistake this
reverts: someone runs `/link` expecting to attach a Discord account but
links a second *Telegram* account instead, permanently combining two
separate people's (or their own two separate) economies.

Players who only want to pool draws should use `/conectar` instead, which merges nothing: connected accounts share
`users.connectionId`, `/coletar` (`UsersDB.collectDraws`) moves the draws to whoever sends it, and `/desconectar`
undoes it. `past_connections` keeps who was connected with whom after that (`UsersDB.getPastConnections`), one row for
each side, and `mergeUsers` carries it over; anything disconnected before migration `0076` was never saved. All of them go back to zero together when one ascends (see Prestige in `02-architecture.md`). Each request is a message to someone else's private chat, so one account sends at most
`CONNECT_REQUESTS_PER_DAY`. The limit of accounts is `MAX_CONNECTED_ACCOUNTS` (`packages/database/constants.ts`), and the player guide reads it from there.

When both accounts are on the same app, `/link` says that one of them will stop existing and points to `/conectar` before merging. `/contas` lists the
accounts merged into this one (`UsersDB.getMergedAccounts`), and `/conectar` says so when someone tries to connect one of them.

**Use `/unlink <@usuário>` (`isAdmin`-guarded, any chat) before doing
anything by hand.** It first asks which of two modes applies, since the two
have very different safety properties:

- **📜 Depois da atualização** calls `UsersDB.undoLastMergeForUser`
  (`packages/database/users.ts`), which finds the target's most recent
  not-yet-undone `'users.merge'` audit log — `mergeUsers` now snapshots
  everything about the secondary account into that row's `metadata` before
  deleting it, specifically so this can rebuild it later — and claim-locks it
  the same way `AuditDB.revertDonation` does (`revertedAt`/`revertedByAdminId`,
  so two staff racing on the same target just makes the second call a no-op).
  It then creates the secondary account's `users` row again, with the id it
  had (a new one only if that id is taken, which only happens in a local
  database whose sequence was set back), and moves back everything
  the snapshot recorded: coins, reputation, `user_cards`, `wishlist`,
  `bought_items`, `card_draw_history`/`audit_logs`/`trades` row ownership, the
  secondary's own `linked_accounts` rows, and any marriage the merge dissolved
  (restored only if the old partner hasn't remarried since — checked against
  live state, not the snapshot). Pastas go back with the names they had, and
  the main account keeps the store items it already had
  before the merge, and loses the past connections and the ascension wait
  that only came from the other one; merges from before the new year's update
  don't have these in the snapshot, so there they stay on the main account.
  Discoteca copies go back like cards, up to what the main account still has.
  So does everything in `MERGE_KEYED_TABLES`/`MERGE_PLAIN_REFS`
  (`packages/database/users.ts`): goals, completion rewards, promo
  redemptions, Discoteca wishlist, auctions, bids, trade listings and offers.
  **What it does *not* restore**: blocks, and, for a merge made before
  migration `0090`, everything in this paragraph, since those snapshots don't
  have it. In that case compare with a backup and move it by hand.
  Those lists also keep the final `DELETE FROM users` from hitting a
  foreign key (every FK into `users` is `NO ACTION`, and a missed one made
  `/link` abort for any account that had, say, one Discoteca item);
  `tests/users/mergeUsersCoverage.test.ts` fails when a new FK into `users`
  isn't covered, so add the new table to one of those two lists.
- **🔓 Antes da atualização** calls `UsersDB.unlinkAllExcept` instead, for a
  merge from before `mergeUsers` started snapshotting (see "No
  `'users.merge'` audit log at all" below) — see that method's own doc
  comment for exactly why a split can't be reconstructed here.
  `staffGroupOnly`-gated (checked inline in the command, not via
  `info.guards`, since the "depois" mode above stays usable from anywhere —
  see `guards.staffGroupOnly` in `packages/commandeer/services/guards.ts`),
  because unlike the "depois" mode it has no shortfall-reporting safety net:
  every *other* platform account currently sharing the mentioned user's row
  gets spun off into a brand-new, empty account (0 coins, 0 cards, nothing),
  and the mentioned account simply keeps everything the shared row already
  has. Not a mint — no coins or cards are created — but also not a fair
  split, since there's no data left to split fairly from. Pick which
  identity should "win" before running it; that choice isn't reversible.

**This cannot always be a full, exact reversal, and the command says so.**
Coins/reputation/card counts are only reversible up to whatever the main
account *currently* has — if it already spent or traded away some of what
came in from the merge, there's no way to tell the merged-in units apart
from the account's own pre-merge units, so `undoLastMergeForUser` clamps to
what's actually available and reports the shortfall in its reply (e.g. "só
consegui devolver 30 de 50 moedas") rather than going negative or refusing
outright. `wishlist`/`bought_items` entries move back only if the main
account still has that exact card/item — if it doesn't, or if it
independently re-added/re-bought the same one since the merge, there's
nothing left to distinguish. None of this needs manual intervention; it's
the expected, disclosed behavior of a merge that had time to be acted on
before someone caught it.

**No `'users.merge'` audit log at all** (a merge from before this logging
existed, or the row was hand-deleted) used to mean reconstructing state from
`card_draw_history`/other logs by hand — `/unlink`'s "🔓 Antes da
atualização" mode above now covers this case directly, at the cost of giving
up an exact split (everything goes to whichever account staff mentions).
Reach for it before doing anything by hand; manual reversal is now really
only for:

- **Staff wants a different clamping decision than "return what's
  available"** (📜 mode) **or a real split instead of "winner takes all"**
  (🔓 mode) — e.g. the main account's post-merge spending should itself be
  undone first so the 📜 reversal comes out exact, or staff has some outside
  way to know the true pre-merge division and wants to honor it instead of
  handing everything to one side. That's a separate manual fix (probably via
  `/dar`/`/tirar`) done *before* running `/unlink`, not something `/unlink`
  itself should be made to guess at.

Like the donation revert, back up affected rows first if you're touching
anything by hand, and if you manually adjust a merge's outcome, mark the
`'users.merge'` audit log's `revertedAt`/`revertedByAdminId` yourself so a
later `/unlink` on the same target doesn't also try to act on it.

## Traffic/abuse analysis: card-catalog scraping

A recurring attack: an account scrapes the full card catalog (name/art/
rarity per card) to recreate it on a rival bot. Not a one-off — worth
recognizing the pattern on sight.

**Pattern**: `/clc` or `/col <subcategory>` (lists every card ID in a
subcategory in one reply — the harvesting step) followed by sequential
`/card <id>` calls for each ID from that list, a few seconds apart, to pull
name/art/rarity individually. Observed only in the attacker's own DM with the
bot, never a group. The account is usually a same-day burner: blank/placeholder
`displayName`, 0 coins, no real `card_draw_history`/`user_cards`/`audit_logs`
activity.

**Investigating**: bounded Dragonfly `commandQueue` traffic analysis — scope
scans by a binary-searched timestamp/id range, never a full-keyspace `SCAN`
(see `05-debugging.md`'s general Dragonfly guidance). Pull `name`,
`timestamp`, `author.id`, `chat.id`, `args` per job (a server-side Lua
`string.match` per field keeps a 10k+ job dump parseable), group by
`author.id`, and look for: high `/card` volume from one author; strictly
ascending integer args with small, consistent gaps (a script, not a human
browsing); a `/clc`/`/col` call shortly before a run of sequential `/card`
ids drawn from that subcategory. Cross-check the suspect `users.id` in
Postgres for the burner tells above.

**Retention caveat**: `commandQueue` only retains ~24h/10k completed jobs
going forward. An account's full history back to creation may not be
recoverable if it's more than a day old — investigate promptly when a
suspicious account is first spotted.

**Response**: prefer `users.obscureMode` over an outright ban. When set,
`/card` (`packages/commandeer/commands/cards/card.ts`) returns a fresh random
name and a placeholder image instead of the real card, for that viewer only —
the command still "succeeds" outwardly, so the scraper keeps harvesting
garbage instead of noticing detection and burning a fresh account. Reserve
`isBanned` for when you want the account to know it's caught. Note
`isBanned` alone doesn't block general commands — only `strade.ts`/
`trade.ts`/`doar.ts` and the general command dispatcher
(`packages/commandeer/services/commands.ts`) check it.
