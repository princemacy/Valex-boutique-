defmodule Valex.Video.TaskPool do
  @moduledoc """
  Shared bounded queue for Supabase video-view RPCs.

  The limit applies across all incoming batches handled by this BEAM instance,
  rather than being reset for every HTTP request.
  """

  use GenServer

  @max_concurrency 8
  @max_pending_events 40
  @task_timeout_ms 5_500
  @call_timeout_ms 29_000

  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: __MODULE__)
  end

  def run(events, authorization) when is_list(events) do
    GenServer.call(__MODULE__, {:run, events, authorization}, @call_timeout_ms)
  end

  @impl true
  def init(_opts) do
    {:ok,
     %{
       queue: :queue.new(),
       active: %{},
       batches: %{},
       pending_count: 0
     }}
  end

  @impl true
  def handle_call({:run, [], _authorization}, _from, state) do
    {:reply, %{accepted: 0, counted: 0, counted_ids: [], failed_ids: []}, state}
  end

  def handle_call({:run, events, authorization}, from, state) do
    event_count = length(events)

    if state.pending_count + event_count > @max_pending_events do
      {:reply, {:error, :busy}, state}
    else
      batch_ref = make_ref()

      batch = %{
        from: from,
        total: event_count,
        remaining: event_count,
        counted_ids: [],
        failed_ids: []
      }

      queue =
        events
        |> Enum.with_index()
        |> Enum.reduce(state.queue, fn {event, index}, acc ->
          :queue.in({batch_ref, index, event, authorization}, acc)
        end)

      next_state = %{
        state
        | queue: queue,
          batches: Map.put(state.batches, batch_ref, batch),
          pending_count: state.pending_count + event_count
      }

      {:noreply, dispatch(next_state)}
    end
  end

  @impl true
  def handle_info({:task_timeout, ref}, state) do
    case Map.pop(state.active, ref) do
      {nil, _active} ->
        {:noreply, state}

      {%{task: task, batch_ref: batch_ref, event: event}, active} ->
        Process.exit(task.pid, :kill)
        Process.demonitor(ref, [:flush])

        next_state =
          %{state | active: active}
          |> finish_event(batch_ref, event, {:error, :timeout})
          |> dispatch()

        {:noreply, next_state}
    end
  end

  def handle_info({ref, result}, state) when is_reference(ref) do
    case Map.pop(state.active, ref) do
      {nil, _active} ->
        {:noreply, state}

      {%{batch_ref: batch_ref, event: event, timer: timer}, active} ->
        Process.cancel_timer(timer)
        Process.demonitor(ref, [:flush])

        next_state =
          %{state | active: active}
          |> finish_event(batch_ref, event, result)
          |> dispatch()

        {:noreply, next_state}
    end
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, state) do
    case Map.pop(state.active, ref) do
      {nil, _active} ->
        {:noreply, state}

      {%{batch_ref: batch_ref, event: event, timer: timer}, active} ->
        Process.cancel_timer(timer)

        next_state =
          %{state | active: active}
          |> finish_event(batch_ref, event, {:error, {:task_exit, reason}})
          |> dispatch()

        {:noreply, next_state}
    end
  end

  defp dispatch(state) do
    cond do
      map_size(state.active) >= @max_concurrency ->
        state

      :queue.is_empty(state.queue) ->
        state

      true ->
        {{:value, {batch_ref, _index, event, authorization}}, queue} =
          :queue.out(state.queue)

        adapter =
          Application.get_env(:valex_video_engine, :rpc_adapter, Valex.Video.SupabaseRPC)

        task =
          Task.Supervisor.async_nolink(Valex.Video.TaskSupervisor, fn ->
            adapter.count(event, authorization)
          end)

        timeout_ms = Application.get_env(:valex_video_engine, :task_timeout_ms, @task_timeout_ms)
        timer = Process.send_after(self(), {:task_timeout, task.ref}, timeout_ms)

        active_entry = %{
          task: task,
          batch_ref: batch_ref,
          event: event,
          timer: timer
        }

        %{state | queue: queue, active: Map.put(state.active, task.ref, active_entry)}
        |> dispatch()
    end
  end

  defp finish_event(state, batch_ref, event, result) do
    case Map.get(state.batches, batch_ref) do
      nil ->
        state

      batch ->
        batch =
          case result do
            {:ok, true} ->
              %{batch | counted_ids: [event["id"] | batch.counted_ids]}

            {:ok, false} ->
              batch

            _failure ->
              %{batch | failed_ids: [event["id"] | batch.failed_ids]}
          end

        remaining = batch.remaining - 1
        pending_count = max(state.pending_count - 1, 0)

        if remaining == 0 do
          GenServer.reply(batch.from, %{
            accepted: batch.total,
            counted: length(batch.counted_ids),
            counted_ids: Enum.reverse(batch.counted_ids),
            failed_ids: Enum.reverse(batch.failed_ids)
          })

          %{
            state
            | batches: Map.delete(state.batches, batch_ref),
              pending_count: pending_count
          }
        else
          %{
            state
            | batches: Map.put(state.batches, batch_ref, %{batch | remaining: remaining}),
              pending_count: pending_count
          }
        end
    end
  end
end
