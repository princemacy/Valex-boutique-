-- Expire ringing calls independently of either browser being online.
-- Only rows still ringing after their 60-second deadline are closed.
CREATE OR REPLACE FUNCTION private.call_expire_missed()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_call record;
  v_now timestamptz := clock_timestamp();
  v_body text;
  v_message_id bigint;
  v_count integer := 0;
  v_exists boolean := false;
BEGIN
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

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION private.call_expire_missed()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.call_expire_missed()
  TO service_role;

-- One server-side sweep per minute; no client/browser needs to remain open.
DO $migration$
DECLARE
  v_exists boolean := false;
  v_job_id bigint;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE
      'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = $1)'
      INTO v_exists
      USING 'valex-call-missed-sweep';

    IF NOT v_exists THEN
      EXECUTE
        'SELECT cron.schedule($1, $2, $3)'
        INTO v_job_id
        USING
          'valex-call-missed-sweep',
          '* * * * *',
          'SELECT private.call_expire_missed();';
    END IF;
  END IF;
END;
$migration$;
