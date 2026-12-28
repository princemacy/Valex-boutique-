-- Expire accepted/active calls whose server-side lease has elapsed.
-- Active calls are metered first, so the final participant-seconds are not lost.
CREATE OR REPLACE FUNCTION private.call_expire_missed()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_call record;
  v_closed public.call_sessions%rowtype;
  v_now timestamptz := clock_timestamp();
  v_body text;
  v_message_id bigint;
  v_client_message_id uuid;
  v_hash text;
  v_seconds bigint;
  v_minutes bigint;
  v_remainder bigint;
  v_count integer := 0;
BEGIN
  -- A ringing call that reaches its 60-second deadline is a missed call.
  FOR v_call IN
    UPDATE public.call_sessions
       SET status = 'missed',
           ended_at = v_now,
           last_activity_at = v_now
     WHERE status = 'ringing'
       AND expires_at <= v_now
    RETURNING id, thread_id, created_by, target_user_id, call_type
  LOOP
    v_body := CASE
      WHEN v_call.call_type = 'video' THEN 'Appel vidéo manqué'
      ELSE 'Appel vocal manqué'
    END;

    INSERT INTO public.chat_messages (
      thread_id, sender_id, kind, body, is_auto, client_msg_id, created_at
    )
    VALUES (
      v_call.thread_id,
      v_call.created_by,
      'system',
      v_body,
      true,
      gen_random_uuid(),
      v_now
    )
    RETURNING id INTO v_message_id;

    UPDATE public.chat_threads
       SET last_message_id = v_message_id,
           last_text = v_body,
           last_at = v_now
     WHERE id = v_call.thread_id
       AND last_at <= v_now;

    PERFORM public.notify_user(
      v_call.created_by,
      'call_missed',
      'Appel manqué',
      'Votre appel VAlex est resté sans réponse.',
      'call:' || v_call.id::text || ':call_missed:' || v_call.created_by::text,
      jsonb_build_object(
        'url', '/#/messages/v2-' || v_call.thread_id::text,
        'call_id', v_call.id,
        'thread_id', v_call.thread_id
      )
    );

    v_count := v_count + 1;
  END LOOP;

  -- Accepted/active/switching calls have a renewable 30-minute server lease.
  -- A live pair of recent heartbeats renews the lease; stale sessions are ended.
  FOR v_call IN
    SELECT *
    FROM public.call_sessions
    WHERE status IN ('accepted','active','switching')
      AND expires_at <= v_now
    ORDER BY expires_at ASC
    FOR UPDATE SKIP LOCKED
  LOOP
    IF v_call.status = 'active' THEN
      -- Finalize the conservative two-party usage meter before closing the room.
      PERFORM public.call_service_account_usage(v_call.id, v_call.created_by);
    END IF;

    UPDATE public.call_sessions
       SET status = 'ended',
           last_error_code = 'call_session_expired',
           ended_at = v_now,
           last_activity_at = v_now
     WHERE id = v_call.id
       AND status IN ('accepted','active','switching')
       AND expires_at <= v_now
    RETURNING * INTO v_closed;

    IF NOT FOUND THEN
      -- A concurrent heartbeat renewed the lease; leave the call running.
      CONTINUE;
    END IF;

    UPDATE public.call_participants
       SET left_at = v_now
     WHERE call_id = v_closed.id
       AND left_at IS NULL;

    v_body := CASE
      WHEN v_closed.call_type = 'video' THEN 'Appel vidéo'
      ELSE 'Appel vocal'
    END;

    IF v_closed.started_at IS NULL THEN
      v_body := v_body || ' annulé';
    ELSE
      v_seconds := greatest(
        1,
        floor(extract(epoch FROM (v_now - v_closed.started_at)))::bigint
      );
      v_minutes := v_seconds / 60;
      v_remainder := v_seconds % 60;
      IF v_minutes > 0 THEN
        v_body := v_body || ' · ' || v_minutes::text || ' min' ||
          CASE WHEN v_remainder > 0 THEN ' ' || v_remainder::text || ' s' ELSE '' END;
      ELSE
        v_body := v_body || ' · ' || v_seconds::text || ' s';
      END IF;
    END IF;

    -- Match the browser's SHA-256-derived message UUID byte-for-byte so
    -- simultaneous browser/server call completion cannot duplicate the row.
    v_hash := encode(
      extensions.digest(
        convert_to('valex-call-system:' || v_closed.id::text, 'UTF8'),
        'sha256'
      ),
      'hex'
    );
    v_client_message_id := (
      substr(v_hash, 1, 8) || '-' ||
      substr(v_hash, 9, 4) || '-5' ||
      substr(v_hash, 14, 3) || '-8' ||
      substr(v_hash, 18, 3) || '-' ||
      substr(v_hash, 21, 12)
    )::uuid;
    INSERT INTO public.chat_messages (
      thread_id, sender_id, kind, body, is_auto, client_msg_id, created_at
    )
    VALUES (
      v_closed.thread_id,
      v_closed.created_by,
      'system',
      v_body,
      true,
      v_client_message_id,
      v_now
    )
    ON CONFLICT (thread_id, sender_id, client_msg_id)
      WHERE client_msg_id IS NOT NULL
      DO NOTHING
    RETURNING id INTO v_message_id;

    IF v_message_id IS NULL THEN
      SELECT id INTO v_message_id
      FROM public.chat_messages
      WHERE thread_id = v_closed.thread_id
        AND sender_id = v_closed.created_by
        AND client_msg_id = v_client_message_id
      LIMIT 1;
    END IF;

    IF v_message_id IS NOT NULL THEN
      UPDATE public.chat_threads
         SET last_message_id = v_message_id,
             last_text = v_body,
             last_at = v_now
       WHERE id = v_closed.thread_id
         AND last_at <= v_now;
    END IF;

    IF v_closed.provider_id IS NOT NULL THEN
      INSERT INTO public.call_provider_events(call_id, provider_id, event_type, reason_code)
      VALUES (v_closed.id, v_closed.provider_id, 'call_stale_cleaned', 'call_session_expired');
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION private.call_expire_missed()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.call_expire_missed()
  TO service_role;
