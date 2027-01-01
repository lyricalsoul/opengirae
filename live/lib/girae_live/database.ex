defmodule GiraeLive.Database do
  @moduledoc """
  The functions this service can call, from drizzle/0086_notifications.sql and 0093_chat.sql. Its user can't read any table,
  and nothing here knows who a player is: a key only says "whoever opened this connection".
  """
  require Logger

  def child_spec(_) do
    Postgrex.child_spec([name: __MODULE__] ++ Application.fetch_env!(:girae_live, __MODULE__))
  end

  @doc "Trades a ticket for a key, once. nil: it was used, it's old, or its player can't be here."
  def open(ticket) do
    with {:ok, [[key]]} <- run("SELECT live.open($1)", [ticket]), do: {:ok, key}
  end

  @doc "`[key, unread, newest, chats]` for each key that still works."
  def look(keys), do: run("SELECT * FROM live.see($1)", [keys])

  @doc "Who this is, and whether the room's pages can know how many people are there. nil: they can't be in this room."
  def enter(key, room) do
    with {:ok, rows} <- run("SELECT * FROM live.enter($1, $2)", [key, room]) do
      case rows do
        [[who, counted]] -> {:ok, {who, counted}}
        [] -> {:ok, nil}
      end
    end
  end

  def read(key, room), do: run("SELECT live.read($1, $2)", [key, room])

  @doc "The message, or `%{\"refused\" => why}`. nil: the key stopped working."
  # as text, or postgrex looks for a json package that isn't here
  def say(key, room, %{ref: ref, text: text, offers: offers, wants: wants}) do
    with {:ok, [[said]]} <-
           run("SELECT live.say($1, $2, $3::text::uuid, $4, $5, $6)::text", [
             key,
             room,
             ref,
             text,
             offers,
             wants
           ]),
         do: {:ok, said && JSON.decode!(said)}
  end

  @doc "Who is typing, as the others get it. nil: they shouldn't be told."
  def typing(key, room) do
    with {:ok, [[who]]} <- run("SELECT live.typing($1, $2)::text", [key, room]),
         do: {:ok, who && JSON.decode!(who)}
  end

  @doc "`[room, message]` for what the staff took down in the last seconds."
  def taken_down, do: run("SELECT * FROM live.taken_down()", [])

  def close(key), do: run("SELECT live.close($1)", [key])

  # the log never has the ticket, the key or what someone wrote
  defp run(query, params) do
    case Postgrex.query(__MODULE__, query, params) do
      {:ok, %{rows: rows}} ->
        {:ok, rows}

      {:error, %Postgrex.Error{postgres: %{code: code}}} ->
        Logger.error("#{query} failed: #{code}")
        :error

      {:error, error} ->
        Logger.error("#{query} failed: #{inspect(error.__struct__)}")
        :error
    end
  end
end
