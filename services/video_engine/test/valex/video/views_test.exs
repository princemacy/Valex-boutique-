defmodule Valex.Video.ViewsTest do
  use ExUnit.Case, async: false

  defmodule FakeRPC do
    def count(%{"id" => id}, _authorization) do
      send(Process.whereis(:video_engine_test_owner), {:view_counted, id})
      {:ok, true}
    end
  end

  setup do
    Process.register(self(), :video_engine_test_owner)
    Application.put_env(:valex_video_engine, :rpc_adapter, FakeRPC)

    on_exit(fn ->
      Application.delete_env(:valex_video_engine, :rpc_adapter)
      Process.unregister(:video_engine_test_owner)
    end)

    :ok
  end

  test "fans a bounded view batch out through supervised concurrent tasks" do
    events =
      for n <- 1..12 do
        %{
          "id" => "00000000-0000-4000-8000-" <> String.pad_leading(Integer.to_string(n), 12, "0"),
          "visitor" => "10000000-0000-4000-8000-000000000001"
        }
      end

    result = Valex.Video.Views.process(events, "Bearer test-user-token")
    assert result.accepted == 12
    assert result.counted == 12
    assert length(result.counted_ids) == 12
    assert result.failed_ids == []

    for _ <- 1..12, do: assert_receive({:view_counted, _id})
  end
end
