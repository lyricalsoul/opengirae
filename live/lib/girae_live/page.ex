defmodule GiraeLive.Page do
  @moduledoc """
  One open page of the site. It has 10 seconds to send its ticket. From then on it gets `{"unread": 3, "newest": 812, "chats": 1}`
  whenever that changes (`chats`: new messages in conversations), and can be in one room of the chat at a time:

      {"do": "enter", "room": 4}    ->  {"room": 4}, or {"room": 4, "closed": true}. also later, when it closes
      {"do": "leave"}
      {"do": "read"}                    nothing in this room is new anymore
      {"do": "typing"}                  every 3 seconds while they type. the others get {"typing": {"id": 7, "displayName": "Ana"}}
      {"do": "stopped"}                 and then {"stopped": 7}, also after 6 seconds without "typing", a message, or leaving
      {"do": "say", "ref": uuid, "text": "oi", "offers": [card ids], "wants": [card ids]}
                                    ->  {"said": message} to everyone in the room, or {"refused": why, "ref": uuid}

  Pages in a public room also get `{"here": 41}`, and any room gets `{"gone": message id}`. Anything else a page sends ends the connection.
  """
  @behaviour Phoenix.Socket.Transport

  alias GiraeLive.{Database, Limits, Rooms}

  @ticket_ms 10_000
  # cloudflare ends a connection that says nothing for 100 seconds
  @ping_ms 30_000
  # in words, so 4 mb. a page needs a few kb
  @max_heap 500_000
  # when a page says someone is typing and then nothing else
  @typing_ms 6_000
  @max_id 2_147_483_647
  @max_text 2_000
  @max_cards 5
  @uuid ~r/\A[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\z/

  @impl true
  def child_spec(_), do: :ignore

  @impl true
  def connect(_),
    do: {:ok, %{key: nil, seen: nil, room: nil, who: nil, counted: false, here: nil, typing: nil}}

  @impl true
  def init(state) do
    Process.flag(:max_heap_size, @max_heap)
    Process.send_after(self(), :too_late, @ticket_ms)
    {:ok, state}
  end

  @impl true
  def handle_in({ticket, opcode: :text}, %{key: nil} = state) when byte_size(ticket) <= 200 do
    with true <- clean?(ticket), {:ok, key} when is_binary(key) <- Database.open(ticket) do
      {:ok, _} = Registry.register(GiraeLive.Pages, key, nil)
      Process.send_after(self(), :ping, @ping_ms)
      {:ok, %{state | key: key}}
    else
      _ -> {:stop, :normal, state}
    end
  end

  def handle_in({text, opcode: :text}, %{key: key} = state) when is_binary(key) do
    with {:ok, asked} <- JSON.decode(text), {:ok, wanted} <- check(asked) do
      act(wanted, state)
    else
      _ -> {:stop, :normal, state}
    end
  end

  def handle_in(_, state), do: {:stop, :normal, state}

  defp check(%{"do" => "enter", "room" => room}) when room in 1..@max_id,
    do: {:ok, {:enter, room}}

  defp check(%{"do" => "leave"}), do: {:ok, :leave}
  defp check(%{"do" => "read"}), do: {:ok, :read}
  defp check(%{"do" => "typing"}), do: {:ok, :typing}
  defp check(%{"do" => "stopped"}), do: {:ok, :stopped}

  defp check(%{"do" => "say", "ref" => ref, "text" => text, "offers" => offers, "wants" => wants})
       when is_binary(ref) and is_binary(text) and byte_size(text) <= @max_text do
    if clean?(text) and ref =~ @uuid and cards?(offers) and cards?(wants),
      do: {:ok, {:say, %{ref: ref, text: text, offers: offers, wants: wants}}},
      else: :error
  end

  defp check(_), do: :error

  # what postgres can take as text
  defp clean?(text), do: String.valid?(text) and not String.contains?(text, <<0>>)

  defp cards?(ids),
    do: is_list(ids) and length(ids) <= @max_cards and Enum.all?(ids, &(&1 in 1..@max_id))

  defp act({:enter, room}, state) do
    state = leave(state)

    with {:allow, _} <- Limits.ask(state.key),
         {:ok, {who, counted}} <- Database.enter(state.key, room) do
      {:ok, _} = Registry.register(Rooms, room, who)
      say(%{room: room}, %{state | room: room, who: who, counted: counted})
    else
      # the page asks again later
      {:deny, ms} -> say(%{refused: "slow", wait: ms}, state)
      _ -> say(%{room: room, closed: true}, state)
    end
  end

  defp act(:leave, state), do: {:ok, leave(state)}
  defp act(:read, %{room: nil} = state), do: {:ok, state}

  defp act(:read, state) do
    with {:allow, _} <- Limits.ask(state.key), do: Database.read(state.key, state.room)
    {:ok, state}
  end

  defp act(:typing, %{room: nil} = state), do: {:ok, state}

  defp act(:typing, state) do
    with {:allow, _} <- Limits.typing(state.who),
         {:ok, %{"id" => _} = who} <- Database.typing(state.key, state.room) do
      {without, who} = Map.pop(who, "without")
      tell(state.room, {:typing, state.who, without, JSON.encode!(%{typing: who})}, state)
      with {timer, _} <- state.typing, do: Process.cancel_timer(timer)

      {:ok, %{state | typing: {Process.send_after(self(), :stopped_typing, @typing_ms), without}}}
    else
      # what was already shown ends by itself
      _ -> {:ok, state}
    end
  end

  defp act(:stopped, state), do: {:ok, stop_typing(state)}

  defp act({:say, message}, %{room: nil} = state),
    do: say(%{refused: "closed", ref: message.ref}, state)

  defp act({:say, message}, state) do
    state = stop_typing(state)

    with {:allow, _} <- Limits.say(state.who),
         {:ok, %{"id" => _} = said} <- Database.say(state.key, state.room, message) do
      {without, said} = Map.pop(said, "without")
      push = JSON.encode!(%{said: said})

      # one sent again after a bad connection is already with the others
      if said["again"],
        do: {:push, {:text, push}, state},
        else: tell(state.room, {:said, state.who, without, push}, state)
    else
      {:deny, ms} -> say(%{refused: "slow", ref: message.ref, wait: ms}, state)
      {:ok, %{"refused" => why}} -> say(%{refused: why, ref: message.ref}, state)
      {:ok, nil} -> {:stop, :normal, state}
      # the database didn't answer. it may have been saved, and sending it again with the same ref is safe
      :error -> say(%{refused: "error", ref: message.ref}, state)
    end
  end

  defp say(what, state), do: {:push, {:text, JSON.encode!(what)}, state}

  # ponytail: only pages of this copy of the service. with a second one, `live` needs to ask for new messages as it does for taken down ones
  defp tell(room, what, state) do
    for {pid, _} <- Registry.lookup(Rooms, room), do: send(pid, what)
    {:ok, state}
  end

  defp leave(%{room: nil} = state), do: state

  defp leave(state) do
    state = stop_typing(state)
    Registry.unregister(Rooms, state.room)
    %{state | room: nil, here: nil}
  end

  defp stop_typing(%{typing: nil} = state), do: state

  defp stop_typing(%{typing: {timer, without}} = state) do
    Process.cancel_timer(timer)
    tell(state.room, {:typing, state.who, without, JSON.encode!(%{stopped: state.who})}, state)
    %{state | typing: nil}
  end

  @impl true
  def handle_info({:look, seen}, %{seen: seen} = state), do: {:ok, state}

  def handle_info({:look, [unread, newest, chats] = now}, state) do
    say(%{unread: unread, newest: newest, chats: chats}, %{state | seen: now})
  end

  # what was on its way when the page left the room
  def handle_info({what, _}, %{room: nil} = state) when what in [:here, :taken_down],
    do: {:ok, state}

  def handle_info({what, _, _, _}, %{room: nil} = state) when what in [:said, :typing],
    do: {:ok, state}

  # their own tabs don't need to know
  def handle_info({:typing, who, _, _}, %{who: who} = state), do: {:ok, state}
  def handle_info(:stopped_typing, state), do: {:ok, stop_typing(state)}

  # `without`: who blocked the one this is from, or the other way around, at this very moment
  def handle_info({what, _, without, push}, state) when what in [:said, :typing] do
    if state.who in without, do: {:ok, state}, else: {:push, {:text, push}, state}
  end

  def handle_info({:taken_down, message}, state), do: say(%{gone: message}, state)
  def handle_info({:here, _}, %{counted: false} = state), do: {:ok, state}
  def handle_info({:here, people}, %{here: people} = state), do: {:ok, state}
  def handle_info({:here, people}, state), do: say(%{here: people}, %{state | here: people})

  # signed out, banned, too old, or live updates were switched off
  def handle_info(:gone, state), do: {:stop, :normal, state}
  def handle_info(:too_late, %{key: nil} = state), do: {:stop, :normal, state}

  def handle_info(:ping, state) do
    Process.send_after(self(), :ping, @ping_ms)
    send(self(), :look_at_room)
    {:push, {:ping, ""}, state}
  end

  # the staff may have closed it
  def handle_info(:look_at_room, %{room: room} = state) when is_integer(room) do
    case Database.enter(state.key, room) do
      {:ok, nil} -> say(%{room: room, closed: true}, leave(state))
      _ -> {:ok, state}
    end
  end

  def handle_info(_, state), do: {:ok, state}

  @impl true
  def terminate(_, %{key: nil}), do: :ok

  def terminate(_, state) do
    stop_typing(state)
    Database.close(state.key)
  end
end
