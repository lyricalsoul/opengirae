defmodule GiraeLive.Application do
  use Application

  @impl true
  def start(_type, _args) do
    children = [
      GiraeLive.Database,
      {Registry, keys: :duplicate, name: GiraeLive.Pages},
      GiraeLive.Watcher,
      GiraeLive.Endpoint
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: GiraeLive.Supervisor)
  end
end
