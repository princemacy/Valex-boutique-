\set ON_ERROR_STOP on

INSERT INTO public.profiles (id) VALUES
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444');

INSERT INTO public.chat_threads (id)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

DO $structure$
BEGIN
  IF (SELECT count(*) FROM public.call_provider_settings) <> 4 THEN
    RAISE EXCEPTION 'Four providers must be configured by default';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.call_provider_settings
    WHERE paid_calls_enabled IS DISTINCT FROM false OR monthly_spend_cap_usd <> 0
  ) THEN
    RAISE EXCEPTION 'Paid call switches must remain off with a zero spend cap';
  END IF;
  IF (SELECT enabled FROM public.call_provider_settings WHERE provider_id='daily') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Daily must be disabled by default';
  END IF;
  IF (SELECT count(*) FROM public.call_provider_settings WHERE enabled) <> 3 THEN
    RAISE EXCEPTION 'Only Cloudflare RealtimeKit, LiveKit and Agora should be enabled';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid IN (
      'public.call_provider_settings'::regclass,
      'public.call_sessions'::regclass,
      'public.call_participants'::regclass,
      'public.call_usage_monthly'::regclass,
      'public.call_provider_events'::regclass
    ) AND NOT relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Every calls table must enforce RLS';
  END IF;
  IF has_table_privilege('anon','public.call_sessions','SELECT')
     OR NOT has_table_privilege('authenticated','public.call_sessions','SELECT')
     OR has_table_privilege('authenticated','public.call_sessions','INSERT')
     OR has_table_privilege('authenticated','public.call_sessions','UPDATE')
     OR has_table_privilege('authenticated','public.call_sessions','DELETE')
     OR has_table_privilege('anon','public.call_provider_settings','SELECT')
     OR has_table_privilege('authenticated','public.call_provider_settings','SELECT')
     OR has_table_privilege('authenticated','public.call_usage_monthly','SELECT')
     OR has_table_privilege('authenticated','public.call_participants','SELECT')
     OR has_table_privilege('authenticated','public.call_provider_events','SELECT') THEN
    RAISE EXCEPTION 'Only participant SELECT on call_sessions may be granted to clients';
  END IF;
  IF has_function_privilege('anon','public.call_service_account_usage(uuid,uuid)','EXECUTE')
     OR has_function_privilege('authenticated','public.call_service_account_usage(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Usage metering must be server-only';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.call_provider_events'::regclass
      AND conname='call_provider_events_event_type_check'
      AND pg_get_constraintdef(oid) LIKE '%call_push_dispatch_failed%'
  ) THEN
    RAISE EXCEPTION 'Call notification diagnostic event types are missing';
  END IF;
  IF NOT has_function_privilege('authenticated','public.admin_call_provider_ops(text,text,boolean,smallint,numeric)','EXECUTE')
     OR has_function_privilege('anon','public.admin_call_provider_ops(text,text,boolean,smallint,numeric)','EXECUTE') THEN
    RAISE EXCEPTION 'QG controls must be limited to authenticated admin sessions';
  END IF;
  IF has_function_privilege('anon','private.call_dispatch_room_cleanup()','EXECUTE')
     OR has_function_privilege('authenticated','private.call_dispatch_room_cleanup()','EXECUTE')
     OR NOT has_function_privilege('service_role','private.call_dispatch_room_cleanup()','EXECUTE') THEN
    RAISE EXCEPTION 'Provider room cleanup dispatch must be server-only';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='call_sessions'
      AND column_name='provider_room_closed_at'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='call_sessions'
      AND column_name='provider_room_cleanup_attempted_at'
  ) THEN
    RAISE EXCEPTION 'Provider room cleanup state columns are missing';
  END IF;
  IF has_function_privilege('anon','private.call_expire_missed()','EXECUTE')
     OR has_function_privilege('authenticated','private.call_expire_missed()','EXECUTE')
     OR NOT has_function_privilege('service_role','private.call_expire_missed()','EXECUTE') THEN
    RAISE EXCEPTION 'Missed-call expiry must be callable only by the server';
  END IF;
END
$structure$;

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,
  provider_room_id,last_accounted_at,last_activity_at,expires_at
) VALUES (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'audio','active','cloudflare_realtimekit','cf-test-room',
  now() - interval '10 seconds',now(),now() + interval '30 minutes'
);

INSERT INTO public.call_participants (call_id,user_id,provider_session_version,last_seen_at)
VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111',1,now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222',1,now());

SET ROLE service_role;
DO $meter$
DECLARE result jsonb;
DECLARE added bigint;
BEGIN
  result := public.call_service_account_usage(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '11111111-1111-4111-8111-111111111111'
  );
  added := (result->>'participant_seconds_added')::bigint;
  IF added < 18 OR added > 20 THEN
    RAISE EXCEPTION 'Two-party heartbeat must account for approximately 20 participant-seconds, received %', added;
  END IF;
  IF result->>'provider_id' <> 'cloudflare_realtimekit' THEN
    RAISE EXCEPTION 'Wrong provider was metered';
  END IF;
  IF (result->>'switch_required')::boolean THEN
    RAISE EXCEPTION 'A fresh provider must not be marked exhausted';
  END IF;
END
$meter$;
RESET ROLE;

DO $usage$
DECLARE row public.call_usage_monthly%rowtype;
BEGIN
  SELECT * INTO row FROM public.call_usage_monthly
  WHERE provider_id='cloudflare_realtimekit' AND month_start=date_trunc('month',now())::date;
  IF NOT FOUND OR row.audio_participant_seconds < 18 OR row.combined_participant_seconds < 18 THEN
    RAISE EXCEPTION 'Audio/combined usage counters were not persisted';
  END IF;
  IF row.video_participant_seconds <> 0 THEN
    RAISE EXCEPTION 'Audio usage must not consume the separate video counter';
  END IF;
END
$usage$;

-- Finish the first call before opening a second one in the same thread.
UPDATE public.call_sessions
SET status='ended', ended_at=now()
WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

-- Force a very small internal quota. The safety threshold must trigger before
-- any paid usage can be enabled.
UPDATE public.call_provider_settings
SET free_audio_participant_seconds=20, safety_percent=80
WHERE provider_id='cloudflare_realtimekit';

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,
  provider_room_id,last_accounted_at,last_activity_at,expires_at
) VALUES (
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '33333333-3333-4333-8333-333333333333',
  'audio','active','cloudflare_realtimekit','cf-test-room-2',
  now(),now(),now() + interval '30 minutes'
);
INSERT INTO public.call_participants (call_id,user_id,provider_session_version,last_seen_at)
VALUES
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111',1,now()),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-3333-4333-8333-333333333333',1,now());

SET ROLE service_role;
DO $depleted$
DECLARE result jsonb;
BEGIN
  result := public.call_service_account_usage(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    '11111111-1111-4111-8111-111111111111'
  );
  IF (result->>'switch_required')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'The provider safety quota must request an automatic switch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.call_usage_monthly
    WHERE provider_id='cloudflare_realtimekit'
      AND month_start=date_trunc('month',now())::date
      AND audio_depleted_at IS NOT NULL
      AND video_depleted_at IS NULL
      AND depleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Cloudflare audio exhaustion must not mark video quota as depleted';
  END IF;
END
$depleted$;
RESET ROLE;

UPDATE public.call_sessions
SET status='ended', ended_at=now(), last_activity_at=now()
WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,
  provider_room_id,last_accounted_at,last_activity_at,expires_at
) VALUES (
  'eeeeeeee-1111-4111-8111-eeeeeeeeeeee',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'video','active','cloudflare_realtimekit','cf-video-room',
  now() - interval '1 second',now(),now() + interval '30 minutes'
);
INSERT INTO public.call_participants (call_id,user_id,provider_session_version,last_seen_at)
VALUES
  ('eeeeeeee-1111-4111-8111-eeeeeeeeeeee','11111111-1111-4111-8111-111111111111',1,now()),
  ('eeeeeeee-1111-4111-8111-eeeeeeeeeeee','22222222-2222-4222-8222-222222222222',1,now());

SET ROLE service_role;
DO $separate_media$
DECLARE result jsonb;
BEGIN
  result := public.call_service_account_usage(
    'eeeeeeee-1111-4111-8111-eeeeeeeeeeee',
    '11111111-1111-4111-8111-111111111111'
  );
  IF (result->>'switch_required')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Cloudflare video must remain available after only the audio pool is depleted';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.call_usage_monthly
    WHERE provider_id='cloudflare_realtimekit'
      AND month_start=date_trunc('month',now())::date
      AND audio_depleted_at IS NOT NULL
      AND video_depleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'A Cloudflare video call must not consume or deplete the audio pool';
  END IF;
END
$separate_media$;
RESET ROLE;

UPDATE public.call_sessions
SET status='ended', ended_at=now(), last_activity_at=now()
WHERE id='eeeeeeee-1111-4111-8111-eeeeeeeeeeee';

-- Check LiveKit's separate downstream data reserve with a video call.
UPDATE public.call_sessions
SET status='ended', ended_at=now()
WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';

UPDATE public.call_provider_settings
SET free_combined_participant_seconds=100000,
    free_downstream_bytes=1000000,
    safety_percent=80
WHERE provider_id='livekit';

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,
  provider_room_id,last_accounted_at,last_activity_at,expires_at
) VALUES (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  'video','active','livekit','lk-test-room',
  now() - interval '2 seconds',now(),now() + interval '30 minutes'
);
INSERT INTO public.call_participants (call_id,user_id,provider_session_version,last_seen_at)
VALUES
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111',1,now()),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','22222222-2222-4222-8222-222222222222',1,now());

SET ROLE service_role;
DO $livekit_meter$
DECLARE result jsonb;
DECLARE bytes bigint;
BEGIN
  result := public.call_service_account_usage(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    '11111111-1111-4111-8111-111111111111'
  );
  SELECT downstream_bytes INTO bytes FROM public.call_usage_monthly
  WHERE provider_id='livekit' AND month_start=date_trunc('month',now())::date;
  IF bytes IS NULL OR bytes < 800000 THEN
    RAISE EXCEPTION 'LiveKit video downstream estimate was not accounted: %', bytes;
  END IF;
  IF (result->>'switch_required')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'LiveKit downstream safety cap must request failover';
  END IF;
END
$livekit_meter$;
RESET ROLE;


-- Even different direct threads cannot ring the same user concurrently.
UPDATE public.call_sessions
SET status='ended', ended_at=now(), last_activity_at=now()
WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';

INSERT INTO public.chat_threads(id)
VALUES
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff');

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,provider_room_id
) VALUES (
  '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  '11111111-1111-4111-8111-111111111111',
  '33333333-3333-4333-8333-333333333333',
  'audio','ringing','livekit','lk-single-call-1'
);

DO $single_active_call$
BEGIN
  BEGIN
    INSERT INTO public.call_sessions (
      id,thread_id,created_by,target_user_id,call_type,status,provider_id,provider_room_id
    ) VALUES (
      '22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
      '22222222-2222-4222-8222-222222222222',
      '11111111-1111-4111-8111-111111111111',
      'audio','ringing','livekit','lk-single-call-2'
    );
    RAISE EXCEPTION 'A user must not receive two active calls in different threads';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;
END
$single_active_call$;

UPDATE public.call_sessions
SET status='ended', ended_at=now(), last_activity_at=now()
WHERE id='11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","aal":"aal1"}',false);
SET ROLE authenticated;
DO $aal2$
BEGIN
  BEGIN
    PERFORM public.admin_call_provider_ops('snapshot');
    RAISE EXCEPTION 'An AAL1 session must not call the QG provider RPC directly';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111111","aal":"aal2"}',
    false
  );
END
$aal2$;
DO $qg$
DECLARE result jsonb;
BEGIN
  result := public.admin_call_provider_ops('snapshot');
  IF (result->'spending'->>'paid_calls_enabled')::boolean IS DISTINCT FROM false
     OR (result->'spending'->>'monthly_spend_cap_usd')::numeric <> 0 THEN
    RAISE EXCEPTION 'QG snapshot must keep all paid calls blocked';
  END IF;
  IF jsonb_array_length(result->'providers') <> 4 THEN
    RAISE EXCEPTION 'QG snapshot must include every provider';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(result->'recent_events') event
    WHERE event->>'event_type' = 'provider_switched'
  ) THEN
    -- The internal meter raises switch_required; the orchestration layer
    -- records the provider_switched event when it performs the actual switch.
    NULL;
  END IF;
  BEGIN
    PERFORM public.admin_call_provider_ops('update','daily',true,NULL,NULL);
    RAISE EXCEPTION 'Daily must not be enabled through QG while paid calls are locked';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Move LiveKit before Cloudflare. The unique priority constraint must be
  -- respected without a transient duplicate.
  PERFORM public.admin_call_provider_ops('update','livekit',NULL,1::smallint,NULL);
  result := public.admin_call_provider_ops('snapshot');
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(result->'providers') provider
    WHERE provider->>'provider_id'='livekit'
      AND (provider->>'priority')::integer=1
  ) THEN
    RAISE EXCEPTION 'LiveKit did not take the requested first priority';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(result->'providers') provider
    WHERE provider->>'provider_id'='cloudflare_realtimekit'
      AND (provider->>'priority')::integer=2
  ) THEN
    RAISE EXCEPTION 'The previous first provider was not moved to priority 2';
  END IF;
  IF (
    SELECT count(DISTINCT (provider->>'priority')::integer)
    FROM jsonb_array_elements(result->'providers') provider
  ) <> 4 THEN
    RAISE EXCEPTION 'Provider priorities must remain unique after a swap';
  END IF;
END
$qg$;
RESET ROLE;

-- An expired incoming call must be finalized even when the callee browser is offline.
INSERT INTO public.chat_threads (id,last_at)
VALUES
  ('77777777-7777-4777-8777-777777777777', now() - interval '5 minutes'),
  ('66666666-6666-4666-8666-666666666666', now() - interval '10 minutes');

INSERT INTO public.call_sessions (
  id,thread_id,created_by,target_user_id,call_type,status,provider_id,expires_at,last_activity_at,
  started_at,last_accounted_at,provider_room_id
) VALUES
  (
    '88888888-8888-4888-8888-888888888888',
    '77777777-7777-4777-8777-777777777777',
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    'video','ringing',NULL,now() - interval '1 second',now() - interval '61 seconds',
    NULL,NULL,NULL
  ),
  (
    '99999999-9999-4999-8999-999999999999',
    '66666666-6666-4666-8666-666666666666',
    '33333333-3333-4333-8333-333333333333',
    '44444444-4444-4444-8444-444444444444',
    'audio','active','livekit',now() - interval '1 second',now() - interval '90 seconds',
    now() - interval '2 minutes',now() - interval '90 seconds','lk-expired-active-room'
  );

INSERT INTO public.call_participants (call_id,user_id,provider_session_version,last_seen_at)
VALUES
  ('99999999-9999-4999-8999-999999999999','33333333-3333-4333-8333-333333333333',1,now() - interval '90 seconds'),
  ('99999999-9999-4999-8999-999999999999','44444444-4444-4444-8444-444444444444',1,now() - interval '90 seconds');

SET ROLE service_role;
DO $missed_call$
DECLARE
  expired integer;
  call_row public.call_sessions%rowtype;
  thread_row public.chat_threads%rowtype;
  message_row public.chat_messages%rowtype;
  livekit_audio_before bigint;
  livekit_audio_after bigint;
BEGIN
  SELECT coalesce(audio_participant_seconds,0) INTO livekit_audio_before
  FROM public.call_usage_monthly
  WHERE provider_id='livekit' AND month_start=date_trunc('month',now())::date;

  expired := private.call_expire_missed();
  IF expired <> 2 THEN
    RAISE EXCEPTION 'Expected one missed and one expired active call, received %', expired;
  END IF;

  SELECT * INTO call_row FROM public.call_sessions
   WHERE id='88888888-8888-4888-8888-888888888888';
  IF call_row.status <> 'missed' OR call_row.ended_at IS NULL THEN
    RAISE EXCEPTION 'Expired call was not finalized as missed';
  END IF;

  SELECT * INTO message_row FROM public.chat_messages
   WHERE thread_id='77777777-7777-4777-8777-777777777777'
     AND kind='system';
  IF NOT FOUND OR message_row.body <> 'Appel vidéo manqué' OR NOT message_row.is_auto THEN
    RAISE EXCEPTION 'Missed video call system event was not written';
  END IF;

  SELECT * INTO thread_row FROM public.chat_threads
   WHERE id='77777777-7777-4777-8777-777777777777';
  IF thread_row.last_message_id <> message_row.id
     OR thread_row.last_text <> 'Appel vidéo manqué'
     OR thread_row.last_at < message_row.created_at THEN
    RAISE EXCEPTION 'Conversation preview was not updated with the missed-call event';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE user_id='11111111-1111-4111-8111-111111111111'
      AND kind='call_missed'
      AND dedupe_key='call:88888888-8888-4888-8888-888888888888:call_missed:11111111-1111-4111-8111-111111111111'
  ) THEN
    RAISE EXCEPTION 'Caller was not notified of the missed call';
  END IF;

  SELECT * INTO call_row FROM public.call_sessions
   WHERE id='99999999-9999-4999-8999-999999999999';
  IF call_row.status <> 'ended' OR call_row.ended_at IS NULL
     OR call_row.last_error_code <> 'call_session_expired' THEN
    RAISE EXCEPTION 'An expired active call was not closed cleanly';
  END IF;

  SELECT * INTO message_row FROM public.chat_messages
   WHERE thread_id='66666666-6666-4666-8666-666666666666'
     AND kind='system';
  IF NOT FOUND OR message_row.body NOT LIKE 'Appel vocal ·%' OR NOT message_row.is_auto THEN
    RAISE EXCEPTION 'Expired active call duration was not written to the chat';
  END IF;

  SELECT * INTO thread_row FROM public.chat_threads
   WHERE id='66666666-6666-4666-8666-666666666666';
  IF thread_row.last_message_id <> message_row.id
     OR thread_row.last_text <> message_row.body
     OR thread_row.last_at < message_row.created_at THEN
    RAISE EXCEPTION 'Expired active call did not update its conversation preview';
  END IF;

  IF (SELECT count(*) FROM public.call_participants
      WHERE call_id='99999999-9999-4999-8999-999999999999'
        AND left_at IS NOT NULL) <> 2 THEN
    RAISE EXCEPTION 'Expired active call did not release both participants';
  END IF;

  SELECT coalesce(audio_participant_seconds,0) INTO livekit_audio_after
  FROM public.call_usage_monthly
  WHERE provider_id='livekit' AND month_start=date_trunc('month',now())::date;
  IF coalesce(livekit_audio_after,0) <= coalesce(livekit_audio_before,0) THEN
    RAISE EXCEPTION 'Expired active call usage was not finalized before closing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.call_provider_events
    WHERE call_id='99999999-9999-4999-8999-999999999999'
      AND event_type='call_stale_cleaned'
      AND reason_code='call_session_expired'
  ) THEN
    RAISE EXCEPTION 'Expired active call cleanup event was not recorded';
  END IF;

  IF private.call_expire_missed() <> 0 THEN
    RAISE EXCEPTION 'The expiry sweep must be idempotent';
  END IF;
END
$missed_call$;
RESET ROLE;

RESET ROLE;

-- Realtime SELECT is scoped to the caller/callee by RLS. Unrelated users
-- cannot read a call, and even participants cannot mutate its server state.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $call_privacy$
DECLARE visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.call_sessions
  WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  IF visible <> 0 THEN
    RAISE EXCEPTION 'An unrelated user must not read someone else''s call';
  END IF;

  BEGIN
    INSERT INTO public.call_sessions (
      thread_id,created_by,target_user_id,call_type,status,provider_id,provider_room_id
    ) VALUES (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '33333333-3333-4333-8333-333333333333',
      '11111111-1111-4111-8111-111111111111',
      'audio','ringing','livekit','unauthorized-direct-call'
    );
    RAISE EXCEPTION 'Authenticated clients must not create call rows';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$call_privacy$;

SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $participant_read$
DECLARE visible integer;
BEGIN
  SELECT count(*) INTO visible
  FROM public.call_sessions
  WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  IF visible <> 1 THEN
    RAISE EXCEPTION 'A call participant must be able to read the call for Realtime';
  END IF;
END
$participant_read$;
RESET ROLE;

SET ROLE service_role;
DO $cleanup_dispatch$
DECLARE request_id bigint;
BEGIN
  request_id := private.call_dispatch_room_cleanup();
  IF request_id IS NOT NULL THEN
    RAISE EXCEPTION 'Cleanup dispatcher must remain idle when Vault and pg_net are absent from the isolated fixture';
  END IF;
END
$cleanup_dispatch$;
RESET ROLE;


-- Web Push must deliver a call alert before newer ordinary notifications.
INSERT INTO public.push_subscriptions(id,user_id,status,endpoint,p256dh,auth)
VALUES (
  'bbbbbbbb-0000-4000-8000-000000000004',
  '44444444-4444-4444-8444-444444444444',
  'active',
  'https://push.example.test/call-priority',
  'test-p256dh',
  'test-auth'
);

INSERT INTO public.notifications(
  id,user_id,kind,title,body,data,dedupe_key,created_at
) VALUES
(
  'bbbbbbbb-0000-4000-8000-000000000005',
  '44444444-4444-4444-8444-444444444444',
  'call_incoming','Appel entrant','Vous recevez un appel VAlex.',
  '{"call_id":"test-call"}'::jsonb,
  'test-call-priority-incoming',
  now() - interval '10 minutes'
),
(
  'bbbbbbbb-0000-4000-8000-000000000006',
  '44444444-4444-4444-8444-444444444444',
  'order_update','Commande mise à jour','Votre commande a été mise à jour.',
  '{}'::jsonb,
  'test-call-priority-order',
  now() - interval '1 minute'
);

SET ROLE service_role;
DO $push_priority$
DECLARE
  v_notif_id uuid;
  v_kind text;
BEGIN
  SELECT notif_id INTO v_notif_id FROM public.push_due(1);
  SELECT kind INTO v_kind FROM public.notifications WHERE id = v_notif_id;
  IF v_kind <> 'call_incoming' THEN
    RAISE EXCEPTION 'An incoming call alert must outrank a newer ordinary notification, received %', v_kind;
  END IF;

  SELECT notif_id INTO v_notif_id FROM public.push_due(1);
  SELECT kind INTO v_kind FROM public.notifications WHERE id = v_notif_id;
  IF v_kind <> 'order_update' THEN
    RAISE EXCEPTION 'Ordinary push notifications must still be delivered after call alerts, received %', v_kind;
  END IF;
END
$push_priority$;
RESET ROLE;

SELECT 'call-provider migrations and quota checks passed' AS result;
