-- Keep structured provider telemetry compatible with call lifecycle diagnostics.
ALTER TABLE public.call_provider_events
  DROP CONSTRAINT IF EXISTS call_provider_events_event_type_check;

ALTER TABLE public.call_provider_events
  ADD CONSTRAINT call_provider_events_event_type_check
  CHECK (event_type IN (
    'selected',
    'call_started',
    'participant_joined',
    'provider_failed',
    'provider_switched',
    'provider_chain_exhausted',
    'call_stale_cleaned',
    'call_system_message_failed',
    'call_notification_failed',
    'call_push_dispatch_unavailable',
    'call_push_dispatch_failed',
    'call_thread_preview_failed'
  ));
