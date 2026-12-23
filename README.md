<img src=".github/icon.png" alt="openGIRAÊ icon" width="64" align="left">

<h1>openGIRAÊ</h1>
A multiplayer gacha game for Telegram and Discord.

<br clear="left">

This is a complete rewrite of Giraê, first announced as the Kitsch project. It has a new visual identity and a new codebase, written in TypeScript.

## Architecture

The old version relied on a lot of local state, which made it hard to scale. In this one, each part is a separate process, and they pass work to each other through BullMQ queues. Trades and other commands with several steps are DBOS workflows: if a process restarts halfway through, the workflow picks up where it stopped.

When someone sends a command, `telegram-inbound` or `discord-inbounder` puts it in a queue. `commandeer` runs it and queues the reply, which `answerer` sends within the platform's rate limits.

The [flowchart](#flowchart) at the end of this page has the details. It's also in [`flow.mermaid`](flow.mermaid).

## Packages

- `@girae/telegram-inbound` - Receives Telegram messages and button clicks, by webhook or long polling.
- `@girae/discord-inbounder` - Does the same for Discord, and registers the slash commands.
- `@girae/commandeer` - Runs the commands, workflows and scheduled jobs.
- `@girae/answerer` - Formats the replies and sends them, retrying when a platform fails.
- `@girae/database` - Schemas and queries, using Drizzle.
- `@girae/services` - The Apple Music integration.
- `@girae/common` - Shared types, queues, command decorators and the messaging API.
- `@girae/i18n` - The texts in Portuguese and English, written in [Pkl](https://pkl-lang.org).
- `@girae/tests` - Test helpers, the local playground and debugging scripts.
- `website` - SvelteKit app with the landing page, the Telegram Mini App and the admin panel.

A separate service built on [lipslap](https://github.com/lyricalsoul/lipslap) draws the profile, wishlist and trade images. Its source code is not public, but the bot runs without it.

## Running locally

You need [Bun](https://bun.sh) 1.4.5 or newer, Docker and [Pkl](https://pkl-lang.org) 0.33 (`brew install pkl`).

```sh
bun install
bun run i18n:build
docker compose -f docker-compose.dev.yaml up -d
cp .env.example .env
# then set the database, Redis and bot token
bun run db:migrate
bun run dev:telegram-all
# or dev:discord-all, or dev:all for both
```

To try commands without a bot token, run `bun run playground` and open the page it prints.

The tests (`bun test`) use your local database, so set it up first.

## Flowchart

```mermaid
flowchart TD
    U(["User on Telegram or Discord"]) --> IN["@girae/telegram-inbound\n@girae/discord-inbounder"]
    IN --> KIND{"Type of event"}

    KIND -->|"Command, or a cmd: button"| QC[("commands queue")]
    KIND -->|"qv: button"| QV[("quickviews queue")]
    KIND -->|"pg: button"| QP[("pages queue")]
    KIND -->|"Button or text a workflow\nis waiting for"| QR[("resume queue")]
    KIND -->|"Anything else"| X(["Ignored"])

    subgraph CMD["@girae/commandeer"]
        CHECK{"Command exists and\nthe user may run it?\n(bans, support channel, guards)"}
        ARGS["Find the subcommand\nand parse its arguments"]
        WF{"Uses a workflow?"}
        DIRECT["Run directly"]
        DBOS["DBOS workflow\n(can wait for a button or text,\neven across restarts)"]
        VIEW["@QuickView handler\n(popup answer)"]
        PAGE["@Page handler\n(edits the message in place)"]
        UP["Upload worker\n(stores the file and\nposts it for review)"]
        CRON["Scheduled jobs\n(resets, store, auctions)"]

        CHECK -->|Yes| ARGS --> WF
        WF -->|No| DIRECT
        WF -->|Yes| DBOS
    end

    QC --> CHECK
    QV --> VIEW
    QP --> PAGE
    QR -->|"DBOS.send()"| DBOS
    DIRECT -.->|"/upload"| QU[("uploads queue")] --> UP

    CMD <--> DB[("PostgreSQL\n@girae/database")]
    CMD -->|"profile, trade and\nwishlist images"| GEN["Image generator\n(closed source, optional)"]

    CHECK -->|"No: reply with the reason,\nif the command exists"| QA
    DIRECT & DBOS & VIEW & PAGE & UP & CRON --> QA[("responses queue")]

    QA --> ANS["@girae/answerer\n(formats, sends, retries)"]
    GEN -.->|"shared volume or URL"| ANS
    ANS --> OUT(["Telegram or Discord API"])

    WEB["website\n(Mini App and admin panel)"] --> DB
    WEB -->|"previews"| GEN
```

## Licensing

Giraê is a **source-available** project under the Server Side Public License (SSPL). Any and all modifications or derivative works must also be published under SSPL. A `LICENSE` file is present in the root of the repository for the full license text.

---

Copyright © 2026 The Authors of the Giraê Project, Inc.

This project is licensed under the Server Side Public License (SSPL). You are allowed to use the source-code, but any and all modifications must be made public. The violation of these terms might incur in legal action. A full copy of the SSPL is present in the `LICENSE` file in the root of this repository.
