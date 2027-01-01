defmodule GiraeLive.Limits do
  @moduledoc """
  How fast one player can do things, whatever number of tabs they have. In memory, so a restart forgives everyone.
  How many people they can write to in a day is in the database.
  """
  # not :ets, where two tabs at the same moment read the same number and both go through
  use Hammer, backend: :atomic, algorithm: :token_bucket

  @doc "5 in a row, then one every 3 seconds. `{:deny, ms}` is how long until the next one."
  def say(who), do: hit({:say, who}, 1, 15, 3)

  @doc "Saying they are still typing. A page does it every 3 seconds."
  def typing(who), do: hit({:typing, who}, 1, 5, 2)

  @doc "Changing rooms and saying it was read, which also go to the database."
  def ask(key), do: hit({:ask, key}, 2, 20, 1)
end
