defmodule Valex.Video.Router do
  use Plug.Router
  import Plug.Conn

  plug(Plug.RequestId)
  plug(Plug.Parsers, parsers: [:json], json_decoder: Jason, length: 16_384)
  plug(:match)
  plug(:dispatch)

  get "/healthz" do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(200, Jason.encode!(%{status: "ok", service: "valex-video-engine"}))
  end

  post "/v1/views/batch" do
    with :ok <- authenticate(conn),
         {:ok, events, authorization} <- validate_payload(conn.body_params) do
      case Valex.Video.Views.process(events, authorization) do
        {:error, :busy} ->
          json_error(conn, 503, "engine_busy")

        result ->
          conn
          |> put_resp_content_type("application/json")
          |> put_resp_header("cache-control", "no-store")
          |> send_resp(200, Jason.encode!(result))
      end
    else
      {:error, :unauthorized} -> json_error(conn, 401, "unauthorized")
      {:error, :invalid_events} -> json_error(conn, 400, "invalid_events")
      {:error, :too_many_events} -> json_error(conn, 413, "too_many_events")
    end
  end

  match _ do
    json_error(conn, 404, "not_found")
  end

  defp authenticate(conn) do
    supplied = conn |> get_req_header("x-valex-video-secret") |> List.first() || ""
    expected = System.get_env("VIDEO_ENGINE_SECRET", "")

    if byte_size(expected) >= 32 and byte_size(supplied) == byte_size(expected) and
         Plug.Crypto.secure_compare(supplied, expected) do
      :ok
    else
      {:error, :unauthorized}
    end
  end

  defp validate_payload(%{"events" => events} = body) when is_list(events) do
    cond do
      length(events) == 0 ->
        {:ok, [], nil}

      length(events) > 20 ->
        {:error, :too_many_events}

      not Enum.all?(events, &valid_event?/1) ->
        {:error, :invalid_events}

      true ->
        with {:ok, authorization} <- validate_authorization(body["authorization"]) do
          {:ok, Enum.uniq_by(events, & &1["id"]), authorization}
        end
    end
  end

  defp validate_payload(_), do: {:error, :invalid_events}

  defp validate_authorization(nil), do: {:ok, nil}

  defp validate_authorization(value) when is_binary(value) do
    if byte_size(value) <= 8_192 and String.starts_with?(value, "Bearer ") do
      {:ok, value}
    else
      {:error, :invalid_events}
    end
  end

  defp validate_authorization(_), do: {:error, :invalid_events}

  defp valid_event?(%{"id" => id, "visitor" => visitor})
       when is_binary(id) and is_binary(visitor) do
    pattern =
      ~r/\A[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\z/

    Regex.match?(pattern, id) and Regex.match?(pattern, visitor)
  end

  defp valid_event?(_), do: false

  defp json_error(conn, status, code) do
    conn
    |> put_resp_content_type("application/json")
    |> put_resp_header("cache-control", "no-store")
    |> send_resp(status, Jason.encode!(%{error: code}))
  end
end
