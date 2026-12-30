defmodule GiraeLive.Watcher do
  @moduledoc "Once a second, asks the database about every open page at once and tells each one its own answer."
  use GenServer

  alias GiraeLive.Database

  @every_ms 1_000
  # what live.look takes
  @at_once 1_000

  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(nil) do
    Process.send_after(self(), :look, @every_ms)
    {:ok, nil}
  end

  @impl true
  def handle_info(:look, state) do
    GiraeLive.Pages
    |> Registry.select([{{:"$1", :"$2", :_}, [], [{{:"$1", :"$2"}}]}])
    |> Enum.chunk_every(@at_once)
    |> Enum.each(&look/1)

    # counted from the end of this one, so a slow database isn't asked twice at the same time
    Process.send_after(self(), :look, @every_ms)
    {:noreply, state}
  end

  defp look(pages) do
    # no answer isn't the same as no page: with the database down, everyone stays
    with {:ok, rows} <- pages |> Enum.map(&elem(&1, 0)) |> Database.look() do
      found = Map.new(rows, fn [key, unread, newest] -> {key, {unread, newest}} end)

      for {key, pid} <- pages do
        send(pid, if(now = found[key], do: {:look, now}, else: :gone))
      end
    end
  end
end
