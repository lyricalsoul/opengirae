defmodule GiraeLive.Page do
  @moduledoc """
  One open page of the site. It has 10 seconds to send its ticket, and from then on it only listens:
  `{"unread": 3, "newest": 812}`, whenever that changes.
  """
  @behaviour Phoenix.Socket.Transport

  alias GiraeLive.Database

  @ticket_ms 10_000
  # cloudflare ends a connection that says nothing for 100 seconds
  @ping_ms 30_000
  # in words, so 4 mb. a page needs a few kb
  @max_heap 500_000

  @impl true
  def child_spec(_), do: :ignore

  @impl true
  def connect(_), do: {:ok, %{key: nil, said: nil}}

  @impl true
  def init(state) do
    Process.flag(:max_heap_size, @max_heap)
    Process.send_after(self(), :too_late, @ticket_ms)
    {:ok, state}
  end

  @impl true
  def handle_in({ticket, opcode: :text}, %{key: nil} = state) when byte_size(ticket) <= 200 do
    with true <- String.valid?(ticket) and not String.contains?(ticket, <<0>>),
         {:ok, key} when is_binary(key) <- Database.open(ticket) do
      {:ok, _} = Registry.register(GiraeLive.Pages, key, nil)
      Process.send_after(self(), :ping, @ping_ms)
      {:ok, %{state | key: key}}
    else
      _ -> {:stop, :normal, state}
    end
  end

  def handle_in(_, state), do: {:stop, :normal, state}

  @impl true
  def handle_info({:look, said}, %{said: said} = state), do: {:ok, state}

  def handle_info({:look, {unread, newest} = now}, state) do
    {:push, {:text, JSON.encode!(%{unread: unread, newest: newest})}, %{state | said: now}}
  end

  # signed out, banned, too old, or live updates were switched off
  def handle_info(:gone, state), do: {:stop, :normal, state}
  def handle_info(:too_late, %{key: nil} = state), do: {:stop, :normal, state}

  def handle_info(:ping, state) do
    Process.send_after(self(), :ping, @ping_ms)
    {:push, {:ping, ""}, state}
  end

  def handle_info(_, state), do: {:ok, state}

  @impl true
  def terminate(_, %{key: nil}), do: :ok
  def terminate(_, %{key: key}), do: Database.close(key)
end
