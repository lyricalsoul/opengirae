defmodule GiraeLive.Application do
  use Application

  @impl true
  def start(_type, _args) do
    children = [
      GiraeLive.Database,
      {GiraeLive.Limits, key_older_than: :timer.minutes(10)},
      {Registry, keys: :duplicate, name: GiraeLive.Pages},
      {Registry, keys: :duplicate, name: GiraeLive.Rooms},
      GiraeLive.Watcher,
      GiraeLive.Endpoint
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: GiraeLive.Supervisor)
  end
end
