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
        {:ok, true}
      after
        Agent.update(stats, fn {active, peak} -> {max(0, active - 1), peak} end)
        if is_pid(owner), do: send(owner, {:view_counted, id})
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

  defmodule BlockingRPC do
    def count(%{"id" => id}, _authorization) do
      owner = Application.get_env(:valex_video_engine, :test_owner)
      send(owner, {:blocking_rpc_started, self(), id})

      receive do
        :release -> {:ok, true}
      end
    end
  end

  test "scheduled task timeouts release the active slot and reply to their batch" do
    Application.put_env(:valex_video_engine, :rpc_adapter, BlockingRPC)
    Application.put_env(:valex_video_engine, :task_timeout_ms, 25)
    event_id = "20000000-0000-4000-8000-000000000099"

    event = %{
      "id" => event_id,
      "visitor" => "10000000-0000-4000-8000-000000000001"
    }

    caller =
      Task.async(fn ->
        Valex.Video.Views.process([event], "Bearer test-user-token")
      end)

    rpc_pid =
      receive do
        {:blocking_rpc_started, pid, ^event_id} -> pid
      after
        1_000 -> flunk("the fake RPC did not start")
      end

    try do
      result = Task.await(caller, 1_000)

      assert result.accepted == 1
      assert result.counted == 0
      assert result.failed_ids == [event_id]
      refute Process.alive?(rpc_pid)
      assert map_size(:sys.get_state(Valex.Video.TaskPool).active) == 0
    after
      if Process.alive?(rpc_pid), do: Process.exit(rpc_pid, :kill)
      Task.shutdown(caller, :brutal_kill)
      Application.delete_env(:valex_video_engine, :task_timeout_ms)
    end
  end

  test "bounds concurrent RPCs globally across simultaneous batches" do
    batches =
      for batch_number <- 1..2 do
        Task.async(fn ->
          events =
            for event_number <- 1..20 do
              suffix = batch_number * 100 + event_number

              %{
                "id" =>
                  "00000000-0000-4000-8000-" <>
                    String.pad_leading(Integer.to_string(suffix), 12, "0"),
                "visitor" => "10000000-0000-4000-8000-000000000001"
              }
            end

          Valex.Video.Views.process(events, "Bearer test-user-token")
        end)
      end

    results = Enum.map(batches, &Task.await(&1, 10_000))

    assert Enum.all?(results, fn result ->
             result.accepted == 20 and
               result.counted == 20 and
               length(result.counted_ids) == 20 and
               result.failed_ids == []
           end)

    for _ <- 1..40, do: assert_receive({:view_counted, _id})

    {active, peak} = Agent.get(Application.get_env(:valex_video_engine, :test_stats), & &1)
    assert active == 0
    assert peak >= 2
    assert peak <= 8
  end
end
