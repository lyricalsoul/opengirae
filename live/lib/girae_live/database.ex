defmodule GiraeLive.Database do
  @moduledoc """
  The three functions this service can call, from drizzle/0086_notifications.sql. Its user can't read any table,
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

  @doc "`[key, unread, newest]` for each key that still works."
  def look(keys), do: run("SELECT * FROM live.look($1)", [keys])

  def close(key), do: run("SELECT live.close($1)", [key])

  # the log never has the ticket or the key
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
