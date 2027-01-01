defmodule GiraeLive.MixProject do
  use Mix.Project

  def project do
    [
      app: :girae_live,
      version: "1.0.0",
      elixir: "~> 1.20",
      start_permanent: Mix.env() == :prod,
      deps: [
        {:phoenix, "~> 1.8.19"},
        {:bandit, "~> 1.16"},
        {:hammer, "~> 7.6"},
        {:postgrex, "~> 0.23.1"}
      ]
    ]
  end

  def application, do: [mod: {GiraeLive.Application, []}, extra_applications: [:logger]]
end
