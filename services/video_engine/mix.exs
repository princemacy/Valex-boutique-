defmodule ValexVideoEngine.MixProject do
  use Mix.Project

  def project do
    [
      app: :valex_video_engine,
      version: "0.1.0",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      deps: deps()
    ]
  end

  def application do
    [
      extra_applications: [:logger, :inets, :ssl],
      mod: {Valex.Video.Application, []}
    ]
  end

  defp deps do
    [
      {:bandit, "~> 1.6"},
      {:plug, "~> 1.17"},
      {:jason, "~> 1.4"},
      {:req, "~> 0.5"}
    ]
  end
end
