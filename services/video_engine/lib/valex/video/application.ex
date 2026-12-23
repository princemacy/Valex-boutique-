defmodule Valex.Video.Application do
  use Application

  @impl true
  def start(_type, _args) do
    port = System.get_env("PORT", "4000") |> String.to_integer()

    children = [
      {Task.Supervisor, name: Valex.Video.TaskSupervisor},
      Valex.Video.TaskPool,
      {Bandit, plug: Valex.Video.Router, scheme: :http, port: port}
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: Valex.Video.Supervisor)
  end
end
