defmodule Valex.Video.Views do
  @moduledoc """
  Bounded OTP fan-out for video view events.
  Supabase remains authoritative and owns per-user/per-visitor daily deduplication.
  """

  @max_concurrency 8
  @timeout_ms 5_000

  def process(events, authorization) when is_list(events) do
    if events == [] do
      %{accepted: 0, counted: 0, counted_ids: [], failed_ids: []}
    else
      adapter = Application.get_env(:valex_video_engine, :rpc_adapter, Valex.Video.SupabaseRPC)

      results =
        Task.Supervisor.async_stream_nolink(
          Valex.Video.TaskSupervisor,
          events,
          fn event -> adapter.count(event, authorization) end,
          max_concurrency: min(length(events), @max_concurrency),
          ordered: true,
          timeout: @timeout_ms,
          on_timeout: :kill_task
        )
        |> Enum.to_list()

      {counted_ids, failed_ids} =
        Enum.zip(events, results)
        |> Enum.reduce({[], []}, fn
          {event, {:ok, {:ok, true}}}, {counted, failed} ->
            {[event["id"] | counted], failed}

          {_event, {:ok, {:ok, false}}}, acc ->
            acc

          {event, _failure}, {counted, failed} ->
            {counted, [event["id"] | failed]}
        end)

      %{
        accepted: length(events),
        counted: length(counted_ids),
        counted_ids: Enum.reverse(counted_ids),
        failed_ids: Enum.reverse(failed_ids)
      }
    end
  end
end

defmodule Valex.Video.SupabaseRPC do
  @moduledoc false

  def count(%{"id" => id, "visitor" => visitor}, authorization) do
    base_url = System.get_env("SUPABASE_URL", "") |> String.trim_trailing("/")
    anon_key = System.get_env("SUPABASE_ANON_KEY", "")

    if base_url == "" or anon_key == "" do
      {:error, :supabase_not_configured}
    else
      bearer = authorization || "Bearer " <> anon_key

      case Req.post(
             base_url <> "/rest/v1/rpc/count_content_view",
             json: %{p_type: "video", p_id: id, p_visitor: visitor},
             headers: [{"apikey", anon_key}, {"authorization", bearer}],
             receive_timeout: 5_000,
             retry: false
           ) do
        {:ok, %{status: status, body: body}} when status in 200..299 ->
          {:ok, body == true}

        {:ok, %{status: status}} ->
          {:error, {:supabase_status, status}}

        {:error, reason} ->
          {:error, reason}
      end
    end
  rescue
    exception -> {:error, exception}
  end
end
