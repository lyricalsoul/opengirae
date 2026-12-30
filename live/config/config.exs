import Config

config :phoenix, :json_library, JSON
config :logger, :default_formatter, format: "$time $metadata[$level] $message\n"

if config_env() == :prod, do: config(:logger, level: :info)
