defmodule Valex.Video.ViewsTest do
  use ExUnit.Case, async: false

  defmodule FakeRPC do
    def count(%{"id" => id}, _authorization) do
      owner = Application.get_env(:valex_video_engine, :test_owner)
      stats = Application.get_env(:valex_video_engine, :test_stats)

      Agent.update(stats, fn {active, peak} ->
        next_active = active + 1
        {next_active, max(peak, next_active)}
      end)

      try do
        Process.sleep(40)
        if is_pid(owner), do: send(owner, {:view_counted, id})
        {:ok, true}
      after
        Agent.update(stats, fn {active, peak} -> {max(0, active - 1), peak} end)
      end
    end
  end

  setup do
    {:ok, stats} = Agent.start_link(fn -> {0, 0} end)
    Application.put_env(:valex_video_engine, :test_owner, self())
    Application.put_env(:valex_video_engine, :test_stats, stats)
    Application.put_env(:valex_video_engine, :rpc_adapter, FakeRPC)

    on_exit(fn ->
      Application.delete_env(:valex_video_engine, :rpc_adapter)
      Application.delete_env(:valex_video_engine, :test_owner)
      Application.delete_env(:valex_video_engine, :test_stats)
      if Process.alive?(stats), do: Agent.stop(stats)
    end)

    :ok
  end

  test "fans a batch out concurrently without exceeding eight supervised tasks" do
    events =
      for n <- 1..20 do
        %{
          "id" => "00000000-0000-4000-8000-" <> String.pad_leading(Integer.to_string(n), 12, "0"),
          "visitor" => "10000000-0000-4000-8000-000000000001"
        }
      end

    result = Valex.Video.Views.process(events, "Bearer test-user-token")
    assert result.accepted == 20
    assert result.counted == 20
    assert length(result.counted_ids) == 20
    assert result.failed_ids == []

    for _ <- 1..20, do: assert_receive({:view_counted, _id})

    {active, peak} = Agent.get(Application.get_env(:valex_video_engine, :test_stats), & &1)
    assert active == 0
    assert peak >= 2
    assert peak <= 8
  end
end
