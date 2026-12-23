// Preloaded via bunfig.toml: every test runs on the same engine as the playground, so none of them can reach Telegram, the bucket or a live dev bot's queues.
import { isolatedEnv } from "./engine/env"
import { handleFiles } from "./engine/files"
import { installTelegram } from "./engine/telegram"
// must load before any command file eagerly binds the real @syncfm/applemusic-api
import "./appleMusicMock"

const files = Bun.serve({ port: 0, hostname: 'localhost', fetch: handleFiles })
files.unref()

Object.assign(process.env, isolatedEnv(process.env, `test-${process.pid}`, files.port!))
installTelegram({ audioFileIds: true })
