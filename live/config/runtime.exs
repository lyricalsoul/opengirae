import Config

# LIVE_DATABASE_URL is the user made by scripts/liveUser.ts, never the one the bot uses
database = URI.parse(System.fetch_env!("LIVE_DATABASE_URL"))
[username, password] = database.userinfo |> String.split(":", parts: 2) |> Enum.map(&URI.decode/1)

# ponytail: no ssl, the database is on the same private network. add `ssl:` if it ever moves out of it
config :girae_live, GiraeLive.Database,
  hostname: database.host,
  port: database.port || 5432,
  database: String.trim_leading(database.path, "/"),
  username: username,
  password: password,
  # the user can have 10, and during a deploy there are two of these services
  pool_size: 4

config :girae_live, GiraeLive.Endpoint,
  adapter: Bandit.PhoenixAdapter,
  server: true,
  url: [host: URI.parse(System.fetch_env!("ORIGIN")).host],
  check_origin: [System.fetch_env!("ORIGIN")],
  http: [
    ip: {0, 0, 0, 0},
    port: String.to_integer(System.get_env("PORT", "4000")),
    # 10 acceptors, so 10 thousand pages
    thousand_island_options: [num_acceptors: 10, num_connections: 1_000, shutdown_timeout: 5_000]
  ]
