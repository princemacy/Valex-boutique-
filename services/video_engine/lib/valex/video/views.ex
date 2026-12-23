defmodule Valex.Video.Views do
  @moduledoc """
  Routes video-view batches through the shared bounded OTP task pool.
  Supabase remains authoritative for visibility, rate limits, and deduplication.
  """

  def process(events, authorization) when is_list(events) do
    Valex.Video.TaskPool.run(events, authorization)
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
