defmodule GiraeLive.Watcher do
  @moduledoc """
  Once a second, asks the database about every open page at once and tells each one its own answer. The same with what was
  taken down from the chat, and how many people are in each room.
  """
  use GenServer

  alias GiraeLive.Database

  @every_ms 1_000
  # what live.look takes
  @at_once 1_000
  # a room with people coming and going would tell everyone in it all the time
  @count_every 5

  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(nil) do
    Process.send_after(self(), :look, @every_ms)
    {:ok, 0}
  end

  @impl true
  def handle_info(:look, turn) do
    GiraeLive.Pages
    |> Registry.select([{{:"$1", :"$2", :_}, [], [{{:"$1", :"$2"}}]}])
    |> Enum.chunk_every(@at_once)
    |> Enum.each(&look/1)

    rooms =
      Registry.select(GiraeLive.Rooms, [{{:"$1", :"$2", :"$3"}, [], [{{:"$1", :"$2", :"$3"}}]}])

    if rooms != [], do: take_down()
    if turn == 0, do: count(rooms)

    # counted from the end of this one, so a slow database isn't asked twice at the same time
    Process.send_after(self(), :look, @every_ms)
    {:noreply, rem(turn + 1, @count_every)}
  end

  defp look(pages) do
    # no answer isn't the same as no page: with the database down, everyone stays
    with {:ok, rows} <- pages |> Enum.map(&elem(&1, 0)) |> Database.look() do
      found = Map.new(rows, fn [key | now] -> {key, now} end)

      for {key, pid} <- pages do
        send(pid, if(now = found[key], do: {:look, now}, else: :gone))
      end
    end
  end

  # each is told for ten seconds, so one that couldn't be asked about isn't missed
  defp take_down do
    with {:ok, rows} <- Database.taken_down() do
      for [room, message] <- rows,
          {pid, _} <- Registry.lookup(GiraeLive.Rooms, room),
          do: send(pid, {:taken_down, message})
    end
  end

  # one person with three tabs is one person
  defp count(rooms) do
    for {_, here} <- Enum.group_by(rooms, &elem(&1, 0)) do
      people = here |> Enum.uniq_by(&elem(&1, 2)) |> length()
      for {_, pid, _} <- here, do: send(pid, {:here, people})
    end
  end
end
