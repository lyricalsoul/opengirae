# Debugging

## The `investigate` script

```sh
bun run investigate <message id | chat id | telegram user id | workflow id>
```

(`packages/tests/scripts/investigate.ts`) — read-only, prints a single
merged, time-sorted timeline of every event matching that ID across:

- Every BullMQ queue (`commandQueue`, `responseQueue`, `discordResponseQueue`, `resumeQueue`,
  `quickViewQueue`, `pageQueue`), across every job state (`waiting`,
  `active`, `completed`, `failed`, `delayed`, `paused`) — matches on job ID,
  `job.data`, or `job.returnvalue`.
- DBOS's own system tables (`dbos.workflow_status`, `dbos.operation_outputs`,
  `dbos.notifications`) via `DBOS_SYSTEM_DATABASE_URL` — matches on workflow
  UUID or a substring match against inputs/output/error/message.

This is the first thing to reach for when something *should* have happened
but didn't (a reply never arrived, a workflow seems stuck) — it tells you
whether the job/workflow ever existed, what state it's in, and what its
recorded input/output/error was, without needing to add temporary logging
and reproduce the issue again. Use a Telegram message ID, chat ID, user ID,
or a DBOS workflow UUID (visible in `commandeer`'s startup/recovery logs) as
the search term.

## The playground

```sh
bun run playground
```

Opens a local page at `http://localhost:4500` (`PLAYGROUND_PORT` changes it)
where you send commands and click buttons as any Telegram user in the local
database, and see the timings, queries, payloads and command info behind each
one. Reach for it to try a command by hand without a Telegram bot. Nothing it
sends reaches Telegram or Discord, but **commands really run on your local
database**.

It lives in `packages/tests/playground/` (`index.ts` the server, `page.html`
the page) and is one process running the real `commandeer` and `answerer`
code on the same engine as the test suite, `packages/tests/engine/`:

- `env.ts` refuses to start unless Postgres and Redis are on localhost, and
  gives the process its own queue suffix, DBOS system database
  (`..._playground` or `..._test`) and fake bot tokens.
- `files.ts` stands in for the S3 bucket with a temp folder.
- `telegram.ts` replaces the one function every `TelegramClient` sends
  through, and rejects what Telegram rejects (text over 4096 characters,
  buttons over 64 bytes, unknown tags, edits that change nothing). A new
  Telegram method used by the bot has to be added to `METHODS` there.
- `trace.ts` records timings by wrapping `registerTransaction`,
  `DBOS.startWorkflow`, `Queue.add` and the workers' processors from outside.
  Only the playground turns it on. Nothing in the bot knows about it, so load
  order matters: queries only show up if `traceQueries` runs before the `*DB`
  classes are imported.

It does not run the cron jobs, Discord formatting or anything
`telegram-inbound` does before queueing (mention stripping, topics, avatars).
History is kept in memory and is gone on restart, and `--watch` restarts it on
every code change.

### Playing a change before it is done

Every new or changed command goes through this, after its tests pass. Read each reply as a player would, and check what
the database kept (draws, coins, cards), not only the text.

- It works: every branch that answers differently, in Portuguese and in English, by id and by name.
- It is refused: someone else clicks the button, no draws or coins left, a missing argument or photo, a name that doesn't
  exist, a player using a staff command, a group when it needs a private chat.
- Things change in the middle: what the message offered ends, sells out or is deleted before the click. Say in the reply what
  happened to the player's draw or coins.
- The same button is clicked several times at once: only one may count.
- What must stay hidden: ask for it as a player by id, by name and in the lists.
- The other commands that touch the same thing: `/clc`, `/card`, `/doar`, `/trade`, `/leilao`, `/del`, `/girar *`, `/ascender`.

To leave your own data alone, run it on a copy of the local database, and drop the copy when done:

```sh
docker exec opengirae-postgres-1 sh -c 'createdb -U girae girae_play && pg_dump -U girae girae | psql -q -U girae girae_play'
DATABASE_URL=<the one in .env, ending in /girae_play> PLAYGROUND_PORT=4555 bun packages/tests/playground/index.ts
```

A script can do what the page does, with JSON: `POST /send` `{user, chat, text, file}` (`user` is a Telegram id, `chat` is `group`,
`dm` or `staff`, `file` is what `POST /upload` answered), `POST /click` `{user, message, data}`, and `GET /state` for the messages and
their buttons. Both POSTs answer before the bot does, so wait until `/state` stops changing. Seed players and rows with `psql`.

## Logging

`packages/common/logger.ts` — `info`/`warn`/`error`/`debug(namespace,
message)`, all just formatted `console.log`. No log level filtering, no
external log aggregation — everything prints to the process's stdout.
`debug()` is fine to add temporarily while diagnosing something live (see
"temporary logging" note below), but should be removed once the root cause
is found, not left in permanently.

**When adding temporary debug logging to trace a live issue**: log at the
boundary where you're uncertain what's actually happening, not everywhere.
For a "a command isn't behaving as if X" report, that's usually the
inbound-normalization layer (what did the platform actually send) and the
command's own branch point (which path did it take, and why) — not every
intermediate function call. Remove it once you've found the actual root
cause; don't leave speculative logging behind "just in case."

## Common gotchas already handled (don't re-discover these)

- **Group `@mention` targeting** (`/album@otherbot`) — stripped/filtered in
  `telegram-inbound/index.ts`'s `stripBotMention()`. A mention that doesn't
  match this bot's username drops the message before it reaches a queue.
  Telegram-only.
- **`photo` vs `animation` vs `document`** — a message's `photo` field is
  multiple *resolutions of one photo* (smallest-first; the largest is the
  one to use), not multiple distinct photos. GIFs arrive as a separate
  `animation` field. An image sent as an **uncompressed file** (the normal
  way admins attach card/vanity art, to dodge Telegram's photo compression)
  arrives as `document`, resolved only when `document.mimeType` starts with
  `image/`. See `resolveMedia()` in `telegram-inbound/index.ts` — all three
  feed the same `Message.photoUrl`, so command code never needs to care
  which one it was.
- **`isAnimatedPhoto` (GIF) vs `isVideo`** — a GIF is not a video, but
  `/upload`'s cativeiro submissions deliberately bucket it as one anyway
  (`isVideoLike()` in `packages/commandeer/services/cards/cativeiro.ts` — used for
  the stored `mediaType`, the review hashtag/emoji, and which `reply()`
  method gets forced). This is intentional, not a shortcut to "fix later":
  distinguishing a GIF from a photo any more precisely than that isn't
  worth the complexity here, and visually a GIF has more in common with a
  video than a static photo. Don't reintroduce a bare `isVideo` check for
  cativeiro classification without also handling `isAnimatedPhoto`.
- **Telegram never includes a profile photo URL on inbound updates** — a
  user's avatar is fetched separately (`tg.getUserProfilePhotos()`, re-hosted
  to our own CDN via `uploadFromUrl`) and throttled to once per hour per user
  (`AVATAR_TTL_MS` in `packages/common/avatarRefresh.ts`, checked against
  `avatarUpdatedAt`) by `refreshAvatarIfStale()`, which runs on every inbound
  message/callback. **A brand-new user's row starts with `avatarUrl: ''`**
  until their first inbound event — anything that needs a real avatar URL
  (Ditto image generation, for instance) can fail outright for a user who's
  never actually messaged/clicked anything yet.
  Since that refresh only ever fires on the avatar *owner's* own activity, an
  inactive user's cached URL can go stale/dead (Telegram's bot-file URLs
  aren't permanent) with nothing to trigger a refresh — `/profile` hit this
  in prod: viewing an inactive user's profile kept reusing their dead
  `avatarUrl`, `sendPhoto` failed identically on all 3 retries, and the
  command produced no reply at all. `profile.ts` now also calls
  `refreshAvatar()` for the *viewed* user (not just the viewer) before
  building the reply, so viewing someone's profile refreshes their avatar
  too, not just their own messages.
- **`uploadFromUrl`'s content-type guess is unreliable for Telegram video URLs, and a wrong guess fails silently** — `guessImageType()` (`packages/common/utilities/storage.ts`) falls back to `application/octet-stream`/`.bin` when neither the fetch response's `content-type` header nor the source URL's extension look like a known type. For every Telegram video, that fallback fired (found in prod: 12/12 `/upload` video submissions since the feature launched got stored as `.bin`). Telegram's `sendVideo` then refuses to play a URL served as `application/octet-stream`, but the failure never surfaces: `reply()` → `settleReply()` (`packages/common/dbos/messaging.ts`) catches send errors and just returns `undefined`, logging once to stdout with no persistent trail — so the caller's `if (reviewMessageId) ...` branch silently no-ops and the row sits with `reviewChatId`/`reviewMessageId` both `NULL` forever, no error anywhere durable. Fix: **when the caller already knows the media type, pass it through instead of re-guessing** — `uploadFromUrl` now takes an optional `isVideo` param (used by `packages/commandeer/worker.ts`'s upload worker) that skips `guessImageType` entirely. If you add another caller that already knows its media is a video (or add other known-type hints), thread it through the same way rather than relying on the guess.
- **Reply-to-topic-anchor false negative**: Telegram auto-attaches
  `reply_to_message` pointing at a forum topic's own "X created the topic"
  service message for ordinary in-topic posts (so clients can tell which
  topic a plain post belongs to, even when the user didn't deliberately
  reply to anything). A naive "does the replied-to message's ID equal the
  topic's thread ID" check can't distinguish that synthetic case from a user
  *genuinely* replying to a message that happens to share that ID — which
  silently breaks any command relying on reply-to-imply-target (e.g.
  `/strade` sometimes claiming it "couldn't find" the person being replied
  to, even though the reply looked correct). The fix: only treat it as
  anchor noise when the replied-to message is actually the synthetic
  `forum_topic_created` service message (`telegramsjs` exposes this as
  `message.forumCreated`), never based on ID equality alone. See
  `packages/telegram-inbound/replyTo.ts`'s `buildReplyTo()` and its test —
  this is exactly the kind of bug that's easy to reintroduce by "simplifying"
  the check back to an ID comparison.
- **Reply retries**: every queued response (`RESPONSE_JOB_OPTIONS`) retries
  3x with exponential backoff. Don't bypass this by calling
  `responseQueueOf(platform).add` directly without job options — transient network
  blips used to silently drop replies with zero retry before this existed.
- **`msg.threadId`/`msg.inTopic`, never `msg.chat.threadId`/`msg.chat.inTopic`** —
  telegramsjs's `Chat` object is patched with topic data per-update, but chat
  objects appear to be cached/reused by chat id, so reading the topic off
  `msg.chat` in a busy multi-topic supergroup can reflect whichever topic
  most recently touched that same chat object, not the current message's
  own topic — messages ended up replied-to (or auto-detected as an
  `/addcard`-style self-service topic) in the wrong/random topic before this
  was caught. `Message` carries its own `threadId`/`inTopic` directly (the
  actual per-message `message_thread_id`/topic flag from the Bot API) — read
  those instead, both in `telegram-inbound/index.ts`'s topic-matching logic
  and when building the normalized `Message.chat.threadId` the rest of the
  bot relies on.

- **`answerer`'s error classification lives in `packages/answerer/error.ts`** (`isPermanentSendError`, `extractRetryAfter`), not inline in `index.ts` — kept separate so it's unit-testable without booting the real BullMQ `Worker`/health server that `index.ts` starts on import. Two gotchas found via a production investigation into jobs burning all 3 retry attempts before failing:
  - Telegram doesn't consistently use HTTP 403 for permanent send failures — "bot was kicked from the supergroup", "not enough rights to send X", "bot was blocked by the user" sometimes arrive as plain 400s instead of 403, so `isPermanentSendError` matches on message text too, not just `err.code === 403`. Same message-matching also covers "message is not modified" (a harmless edit no-op, not really a failure) and "message to be replied/edit not found" (the target message is gone) — both permanent, neither worth 3 retries. `answerer`'s worker treats a match as a normal completion (logs and returns), not a BullMQ failure — nothing can be done about these from a retry, so they shouldn't show up in failure counts/alerting either.
  - `editMessageMedia`'s flood-control error doesn't always set `parameters.retry_after`, even though the retry delay is still present in the message text ("Too Many Requests: retry after N") — `extractRetryAfter` falls back to parsing it. Without this, `answerer` retried on BullMQ's default ~3s backoff instead of Telegram's actual (much longer) cooldown, guaranteeing the retry hit the same rate limit and the message never sent.

- **A process that is up, "healthy" and doing nothing** — found in prod after a
  Docker restart: one `commandeer` ran only crons for 10 hours. `@redis/client`
  6.1.0 could break its own list of queued commands when several timed out
  together (startup blocks the process for seconds while the commands load), and
  then never sent another one while `isReady` stayed `true`. Fixed by redis 6.4;
  `packages/common/tests/redis.test.ts` fails on the old version. `/health` now
  pings Redis (`redisAnswers()` in `packages/common/health.ts`), so never go back
  to checking `isReady` alone. Docker only marks the container `unhealthy`, it
  doesn't restart it. To spot one, compare the containers' logs: a stuck one
  repeats `TimeoutError` and completes no jobs. `discord-inbounder` logs a failed
  request and goes on, but exits when Redis stopped answering, so Docker starts it
  again (`packages/discord-inbounder/survive.ts`). It also exits after 3 minutes with
  no connection to Discord, or 10 drops in a minute: the library gives up on some
  closes and reconnects with no pause after others. Its `/health` checks that connection too.
- **The bot stops answering on both platforms after some network trouble, and only a restart helps.** `@discordeno/rest` counts a request
  when it starts and only gives it back when Discord answers. One that failed on the network left its channel waiting forever, each
  later message there held a slot of `answerer`, and five stopped it. `withTimeouts` (`packages/common/discordRest.ts`) fixes it and
  adds a time limit: wrap every REST manager in it. `answerer/tests/discordRest.test.ts` runs the real library against a server that
  fails. Telegram and Discord also have a queue each now, so one can't stop the other.
- **A request with no time limit waits 6 minutes on Bun.** Every `fetch` to somewhere else takes `signal: AbortSignal.timeout(...)`.
- **A chat Telegram told to wait is left alone until then** (`answerer/pauses.ts`). Its next messages wait too, without asking.
- **Clicks and commands that sometimes do nothing, with one worker failing on `Command timed out after 5000ms` at once** — found in prod
  after a deploy. A BullMQ `Queue` keeps the promise of its setup, error included, so when the version check timed out while the
  commands loaded, every `add` of that process failed with that old error, and `/health` still answered. `queue/index.ts` waits for every queue
  before anything else loads (`packages/common/tests/queueReady.test.ts`): add a new queue to that list. What the command did is already saved
  when this happens, only the reply is lost.
- **A fake Discord gateway in a test needs a `heartbeat_interval` of about 2 seconds or
  more** (`packages/discord-inbounder/tests/watch.ts`). Under that, discordeno allows itself 0
  requests and loops forever, which looks like a bug of ours and can't happen with the real one.

## Test-suite pollution: stale rows from a crashed run

Since tests run against a real local Postgres (see `01-setup.md`,
`03-commands.md`), a test that crashes or gets killed mid-run before its
`afterAll` executes leaves orphaned rows behind. The next run (possibly
days later, possibly touching completely unrelated code) can then fail with:

```
error: duplicate key value violates unique constraint "categories_name_unique"
```

or similar, on a table your change never touched. Before assuming your code
introduced a regression:

1. Query for the specific offending name/value the error mentions (e.g.
   `SELECT * FROM categories WHERE name ILIKE 'Test Concurrency%'`).
2. If found and clearly a test fixture (matches a `beforeAll` in some
   `*.test.ts` file, not real data), delete it and any rows that reference
   it (check for a card/subcategory/user chain — same test's `beforeAll`
   usually shows you the full set to clean up, in insert order — delete in
   reverse).
3. **Reset the affected table's identity sequence** if the deleted row(s)
   were at or near the current max ID:
   ```sql
   SELECT setval(pg_get_serial_sequence('categories', 'id'), (SELECT MAX(id) FROM categories));
   ```
   Skipping this step is how the *next* insert can collide again even after
   cleanup — a `generatedAlwaysAsIdentity()` column doesn't know rows were
   deleted out from under it.
4. Re-run the full suite (`bun test`, not just the one file) to confirm it's
   actually clean, not just that one symptom.

If the test uses `TestFixtures` (`@girae/tests`, see `03-commands.md`),
`fx.cleanup()` logs which specific step failed (via `console.error`) instead
of aborting the rest of the teardown queue on the first error — check the
run's output for that message before manually hunting for orphaned rows;
it'll usually name the exact table/constraint that needs a look, and a
cleanup ordering bug (an `onCleanup()` registered before something that
later ends up referencing it) is the most common cause.

## When a test involving `reply()`/BullMQ feels flaky

See `03-commands.md`'s testing section — the short version: don't assert on
`sentMessages` immediately after a command's
`execute()` promise resolves (the real queue round-trip can lag), and never
`mock.module()` a shared module like `@girae/common/dbos/messaging` without
accounting for `bun test`'s single shared module registry across every file
in a run. Prefer asserting the same underlying decision/DB state the command
checks over racing the reply queue at all.
