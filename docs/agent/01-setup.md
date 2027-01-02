# Setting up openGIRAÊ locally

Read this before touching anything else in `docs/agent/` — the other docs
assume you have a running bot to poke at.

## Prerequisites

- [Bun](https://bun.sh) (the whole monorepo runs on Bun, not Node — `bun run`,
  `bun test`, `bun install`, no `npm`/`yarn`/`pnpm` anywhere)
- Docker (for local Postgres + Redis-compatible storage)
- [Pkl](https://pkl-lang.org) 0.33 (`brew install pkl`), which builds the translated texts

## 1. Install dependencies

```sh
bun install
```

This is a Bun workspace (`packages/**` + `website`, see root `package.json`).
One install at the root covers every package.

```sh
bun run i18n:build
```

Builds the texts into `packages/i18n/generated`, which git ignores. Nothing starts without it (`Cannot find module
'@girae/i18n/...'`). Run it again after a pull or a change in `packages/i18n/texts`. CI and both Dockerfiles run it themselves.

## 2. Start local infra

```sh
docker compose -f docker-compose.dev.yaml up -d
```

Brings up two containers:

- **`postgres`** (Postgres 18) on `localhost:5433` (not 5432 — deliberately
  offset to avoid colliding with a system Postgres), user/pass/db all `girae`.
- **`dragonfly`** (DragonflyDB, a Redis-protocol-compatible store) on
  `localhost:6379`. Used for BullMQ queues, DBOS's notification/recv-send
  plumbing, and short-lived state (link codes, pending workflow steps).

Both use named Docker volumes, so data survives `docker compose down` (not
`down -v`).

## 3. Environment variables

Copy `.env.example` to `.env` at the repo root and fill in what you need:

```sh
cp .env.example .env
```

| Var | Required for | Notes |
|---|---|---|
| `DATABASE_URL` | everything | `postgres://girae:girae@localhost:5433/girae` for local docker |
| `DBOS_SYSTEM_DATABASE_URL` | `commandeer` | DBOS's own bookkeeping DB — same Postgres instance, different DB name (`girae_dbos_sys`), created automatically |
| `REDIS_URL` | everything | `redis://localhost:6379` for local docker. `website/.env` needs it too, or `/beta/girar` can't draw |
| `TELEGRAM_TOKEN` | Telegram bot | from [@BotFather](https://t.me/botfather) |
| `TELEGRAM_WEBHOOK_URL` | — | leave unset for local dev — `telegram-inbound` falls back to long polling, no public URL needed |
| `TELEGRAM_WEBHOOK_SECRET` | — | leave unset: one is made from the token, and updates without it are refused (`telegram-inbound/webhook.ts`). Anyone who could send one would be anyone they want, staff included |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | player sign-in with Discord | website and commandeer. Unset: no Discord button, and the bot's Discord messages keep pointing at Telegram |
| `DISCORD_ACTIVITY` | the Mini App inside Discord | `1` once Activities are on in the portal. website, commandeer and discord-inbounder, see "Turning on player sign-in" |
| `DISCORD_ACTIVITY_HOSTS` | the Mini App inside Discord | more URL mappings as `host=/prefix,host=/prefix`, like the image generator's host |
| `TELEGRAM_OIDC_CLIENT_ID` / `TELEGRAM_OIDC_CLIENT_SECRET` | player sign-in with Telegram in a browser | from BotFather's Web Login. The secret isn't the bot token. Unset: no Telegram button |
| `DISCORD_TOKEN` | Discord bot | from the Discord Developer Portal |
| `DISCORD_DEV_GUILD_ID` | Discord bot (dev) | set to a test guild ID for instant slash-command registration; unset registers globally (up to 1h propagation) |
| `MISTRAL_API_KEY` / `MISTRAL_MODEL` | `/addcard`'s AI inference | optional locally — inference just fails gracefully without it |
| `DITTO_URL` / `DITTO_API_KEY` | profile/trade/wishlist card images | optional — every image-generating call degrades to `null`/a placeholder without it, nothing crashes |
| `GENERATED_MEDIA_DIR` | faster image replies | optional: the folder where the generator's results are mounted. Set only on the answerer in production; without it Telegram downloads the images by URL |
| `S3_*` | avatar/card image uploads | optional locally for the same reason — uploads just fail, don't block command logic |
| `ANNOUNCEMENT_CHAT_ID` / `ANNOUNCEMENT_THREAD_ID` | new-content announcement cron | optional — unset means `CronJobs.announceNewContent` no-ops, same degrade-gracefully shape as Ditto/S3/Mistral |
| `TOMBO_URL` / `TOMBO_SERVER_URL` | the website's errors, sent to Tombo | `website/.env` only. The first has the public key and goes to every page, the second has the private one. Unset: they're only in the log. See "Errors go to Tombo" in `02-architecture.md` |

**Nothing above is required to get commands responding** except `DATABASE_URL`,
`DBOS_SYSTEM_DATABASE_URL`, `REDIS_URL`, and whichever platform token
(`TELEGRAM_TOKEN`/`DISCORD_TOKEN`) you're testing against. Everything else
(AI inference, Ditto images, S3 uploads) is optional infrastructure that
degrades gracefully — see `02-architecture.md`'s "Third-party services" for
exactly how each one fails safe.

**`website/` has its own separate `.env`** (different cwd for Vite/SvelteKit) —
copy `website/.env.example` to `website/.env` too if you're touching the
Mini App or admin panel. It needs the *same* `TELEGRAM_TOKEN` duplicated in,
since `playerProcedure` validates Mini App init-data against it.

The Mini App (`/app` routes) has *two* gates that both need a signed-in player:
`AuthGate.svelte` client-side and `playerProcedure` server-side. A player is
Telegram init-data, or a session from the Discord or Telegram sign-in (see
"Player sessions" in `02-architecture.md`). For loading it directly in a
browser during local dev without either,
set `website/.env`'s
`BYPASS_TELEGRAM_AUTH_DO_NOT_USE_THIS_IN_PROD_PRETTY_PLEASE=1`. This is a
private (non-`PUBLIC_`) var, read server-side in both places —
`resolvePlayer` (`website/src/lib/server/player/resolve.ts`)
directly, and `app/+layout.server.ts` reads it and passes the boolean down
as page data for `+layout.svelte` to use, since Svelte components can't read
private env vars directly. It falls back to a fixed dev account
(`DEV_BYPASS_TELEGRAM_ID` in `resolve.ts`) — that account's telegram
id must already be linked (e.g. from a real bot interaction), the bypass
doesn't create one, it just skips the init-data check. Never set this in a
real deployment. Besides the env var it also requires `ORIGIN` to be a
localhost URL (`website/src/lib/trpc/middleware/authBypass.ts`), so a stray
flag in a real deployment stays inert. Changing it requires a dev-server restart (`bun run dev`)
to take effect — SvelteKit reads env vars at server start, not per-request.

## 4. Run database migrations

```sh
bun run db:migrate
```

Runs `scripts/migrate.ts` against `DATABASE_URL`. Creates both the app schema
and (on the bot process's first `DBOS.launch()`) DBOS's own system tables.
Re-run this after pulling changes that touch `packages/database/schemas/` or
add a new `drizzle/*.sql` migration file.

## 5. Run the bot

```sh
bun run dev:all
```

Starts all four worker processes in parallel (`--watch`, auto-restarts on
file change):

- `dev:discord-inbounder` (port 8080)
- `dev:telegram-inbound` (port 8081)
- `dev:commandeer` (port 8082)
- `dev:answerer` (port 8083)

No bot token at hand? `bun run playground` runs commands from a local page
instead, see `05-debugging.md`.

Only testing one platform? `dev:telegram-all` / `dev:discord-all` skip the
other inbounder. See `02-architecture.md` for what each process actually does.

## 6. Run the website (optional)

```sh
cd website && bun run dev
```

SvelteKit dev server on `localhost:5173`. The Mini App routes (`/app`) need
real Telegram init-data to render anything past a "only works in Telegram"
gate — see `02-architecture.md`'s website section for how that's normally
tested (a BotFather-configured tunnel, not visiting `localhost:5173` directly
in a browser).

### Turning on player sign-in

Each part is off until its variables are set. Check the claim named in
`docs/superpowers/specs/2026-12-28-mini-app-auth-unverified.md` before each.

1. **Migration `0083`** first. It's safe alone.
2. **Discord in a browser:** register `<ORIGIN>/api/player/discord/callback` as a redirect in the portal, then set
   `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`. The bot's Discord links then open `girae.io/app`.
3. **Telegram in a browser** (claims 1 and 7): in BotFather's Web Login register `<ORIGIN>/api/player/telegram/callback`,
   then set both `TELEGRAM_OIDC_*`.
4. **Inside Discord** (claims 2 to 6): off on purpose since 2026-12-29, because opening an Activity posts an invite in the
   chat. It's kept for the minigames. To turn it on: add the URL mappings below, turn Activities on, set `DISCORD_ACTIVITY=1`, restart
   `website`, `commandeer` and `discord-inbounder`, then send `/sync`. Do the last three together: with Activities on and
   the flag off, the bot's command list doesn't have the Entry Point command, and Discord refuses it (error 50240). To turn
   it off, turn Activities off in the portal before removing the flag.

| Prefix | Target |
|---|---|
| `/cdn` | `cdn.girae.io` |
| `/avatars-discord` | `cdn.discordapp.com` |
| `/itunes` | `itunes.apple.com` |
| `/clips` | `audio-ssl.itunes.apple.com` |
| `/apple/{subdomain}` | `{subdomain}.mzstatic.com` |
| whatever you choose | the image generator's public host, also in `DISCORD_ACTIVITY_HOSTS` |
| `/` | `girae.io` |

Keep `/` last: Discord uses the first prefix that matches.

The list in code is `DEFAULT_HOSTS` (`website/src/lib/app/assets.ts`). Change both.

### Turning on web accounts

Accounts made at `/beta/criar` with only an email (see "Web accounts" in `02-architecture.md`). Everything below is needed: the
pages say "closed" until it's all there.

1. **Migrations `0084` and `0085`** first. They're safe alone.
2. **Mail**, in both `.env` and `website/.env`, because the website sends codes and `commandeer` sends staff's decisions:
   `MAIL_API_KEY` and `MAIL_FROM`. The API is Resend's. `MAIL_API_URL` points to another service with the same one.
   The domain in `MAIL_FROM` needs SPF and DKIM, or codes land in spam.
3. **`BETTER_AUTH_SECRET`** in `website/.env`. It also keys the hashes that tell repeated accounts apart, so changing it
   makes everyone look new, and codes on their way stop working.
4. **`ADDRESS_HEADER`** in `website/.env`: the header where the proxy puts the visitor's address (`cf-connecting-ip` behind
   Cloudflare). The server must not be reachable around that proxy, or anyone can write the header. Not needed when
   `ORIGIN` is localhost.

5. **"Aceitar contas novas pelo site"** in `/admin/settings`, off by default. Migration `0085` adds it.

New accounts wait in `/admin/contas`.

Locally, `MAIL_TO_CONSOLE=1` prints the mails instead of sending them. It does nothing when `NODE_ENV=production`.

### Turning on live notifications

`/beta/notificacoes` works without this, and only changes when a page is opened. The live service (`live/`) needs, in this order:

1. **Migration `0086`.**
2. **Its database user**: `bun scripts/liveUser.ts` prints `LIVE_DATABASE_URL` once. `DATABASE_URL` has to be a user that can create others.
   Running it again changes the password. If it lists things the user can reach, fix those first.
3. **The container**: `COMPOSE_PROFILES=live` and `LIVE_DATABASE_URL` in the `.env` next to `docker-compose.yaml`. `ORIGIN` is
   `https://girae.io` if unset. The proxy sends `girae.io/live` to its port 4000, keeping the path.
   Production doesn't use this repo's `docker-compose.yaml`: Dokploy has its own, with the images `docker-publish.yml` builds on every push
   to `main` (`bot-main`, `website-main`, `live-main`). There, step 2 is `docker exec <a commandeer container> bun scripts/liveUser.ts`, after a deploy ran the migration.
4. **`LIVE_URL=wss://girae.io/live/websocket`** in the website's env.
5. **"Atualizar notificações na hora"** in `/admin/settings`, off by default. Turning it off disconnects everyone.

Locally, with Elixir 1.20: `cd live && mix deps.get && LIVE_DATABASE_URL=... ORIGIN=http://localhost:5173 mix run --no-halt`, and
`LIVE_URL=ws://localhost:4000/live/websocket` in `website/.env`. `live/test/live.test.ts` runs the real service, and is skipped
until `mix deps.get` was run there.

## 7. Run the tests

```sh
bun test
```

Runs every `*.test.ts` across every package against your **real local
Postgres** (no separate test DB, no mocking of the database layer — see
`03-commands.md`'s testing section for why, and the conventions that keep
this safe). Takes a few seconds. If a test leaves orphaned rows behind (a
crashed run, a missing `afterAll`), later runs can fail with
`duplicate key value violates unique constraint` on an unrelated test — see
`05-debugging.md` for how to find and clean that up.

## 8. Update the command lists

Send `/sync` to the bot as staff. It replaces Telegram's command menu and Discord's slash commands with every
public command, on the bots in `TELEGRAM_TOKEN` and `DISCORD_TOKEN` (only in the test server when
`DISCORD_DEV_GUILD_ID` is set). Do it after adding, renaming or rewording a command. Telegram commands work
without it, they just don't show in the menu, and `discord-inbounder` also registers Discord's when it starts.
