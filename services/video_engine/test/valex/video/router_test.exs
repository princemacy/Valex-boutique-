defmodule Valex.Video.RouterTest do
  use ExUnit.Case, async: false
  use Plug.Test

  @opts Valex.Video.Router.init([])
  @event_id "7e18b000-0000-4000-8000-000000000001"
  @visitor "10000000-0000-4000-8000-000000000001"

  setup do
    System.put_env("VIDEO_ENGINE_SECRET", String.duplicate("s", 40))
    on_exit(fn -> System.delete_env("VIDEO_ENGINE_SECRET") end)
    :ok
  end

  test "rejects requests without the Worker-to-engine secret" do
    conn =
      conn(:post, "/v1/views/batch", Jason.encode!(%{"events" => []}))
      |> put_req_header("content-type", "application/json")
      |> Valex.Video.Router.call(@opts)

    assert conn.status == 401
  end

  test "rejects batches larger than twenty events" do
    events = Enum.map(1..21, fn _ -> %{"id" => @event_id, "visitor" => @visitor} end)

    conn =
      conn(:post, "/v1/views/batch", Jason.encode!(%{"events" => events}))
      |> put_req_header("content-type", "application/json")
      |> put_req_header("x-valex-video-secret", String.duplicate("s", 40))
      |> Valex.Video.Router.call(@opts)

    assert conn.status == 413
  end

  test "rejects malformed visitor identifiers" do
    body = %{"events" => [%{"id" => @event_id, "visitor" => "not-a-uuid"}]}

    conn =
      conn(:post, "/v1/views/batch", Jason.encode!(body))
      |> put_req_header("content-type", "application/json")
      |> put_req_header("x-valex-video-secret", String.duplicate("s", 40))
      |> Valex.Video.Router.call(@opts)

    assert conn.status == 400
  end
end
