-- Track and retry terminal provider-room cleanup without exposing any provider token.
ALTER TABLE public.call_sessions
  ADD COLUMN IF NOT EXISTS provider_room_closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_room_cleanup_attempted_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_room_cleanup_error text
    CHECK (
      provider_room_cleanup_error IS NULL
      OR provider_room_cleanup_error ~ '^[a-z0-9_]{1,80}$'
    );

CREATE INDEX IF NOT EXISTS call_sessions_room_cleanup_idx
  ON public.call_sessions (ended_at)
  WHERE status IN ('missed','ended','failed','declined')
    AND provider_room_id IS NOT NULL
    AND provider_room_closed_at IS NULL;

COMMENT ON COLUMN public.call_sessions.provider_room_closed_at IS
  'Server confirmation that the provider room has been disabled or deleted.';
COMMENT ON COLUMN public.call_sessions.provider_room_cleanup_attempted_at IS
  'Last server-side provider room cleanup attempt; retries are backoff-limited.';
COMMENT ON COLUMN public.call_sessions.provider_room_cleanup_error IS
  'Sanitized provider cleanup error code; never stores tokens or provider response bodies.';

CREATE OR REPLACE FUNCTION private.call_dispatch_room_cleanup()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'extensions', 'net', 'vault', 'pg_temp'
AS $function$
DECLARE
  v_secret text;
  v_timestamp text;
  v_signature text;
  v_request_id bigint;
  v_pending boolean := false;
BEGIN
  IF to_regclass('vault.decrypted_secrets') IS NULL
     OR to_regclass('net.http_request_queue') IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.call_sessions
    WHERE status IN ('missed','ended','failed','declined')
      AND provider_room_id IS NOT NULL
      AND provider_room_closed_at IS NULL
      AND (
        provider_room_cleanup_attempted_at IS NULL
        OR provider_room_cleanup_attempted_at < clock_timestamp() - interval '5 minutes'
      )
  ) INTO v_pending;

  IF NOT v_pending THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret
    INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'call_cleanup_hmac_key'
  LIMIT 1;

  IF coalesce(v_secret, '') = '' THEN
    RETURN NULL;
  END IF;

  v_timestamp := floor(extract(epoch FROM clock_timestamp()))::bigint::text;
  v_signature := encode(extensions.hmac(v_timestamp, v_secret, 'sha256'), 'hex');

  v_request_id := net.http_post(
    'https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-call-cleanup',
    jsonb_build_object('limit', 25),
    '{}'::jsonb,
    jsonb_build_object(
      'Content-Type', 'application/json',
      'x-valex-timestamp', v_timestamp,
      'x-valex-signature', v_signature
    ),
    5000
  );

  RETURN v_request_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.call_dispatch_room_cleanup()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.call_dispatch_room_cleanup()
  TO service_role;

DO $migration$
DECLARE
  v_job_exists boolean := false;
  v_job_id bigint;
BEGIN
  IF to_regclass('vault.secrets') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM vault.secrets WHERE name = 'call_cleanup_hmac_key'
     ) THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'call_cleanup_hmac_key',
      'HMAC signing key for the internal VAlex call room cleanup dispatcher'
    );
  END IF;

  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE
      'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = $1)'
      INTO v_job_exists
      USING 'valex-call-room-cleanup';

    IF NOT v_job_exists THEN
      EXECUTE
        'SELECT cron.schedule($1, $2, $3)'
        INTO v_job_id
        USING
          'valex-call-room-cleanup',
          '* * * * *',
          'SELECT private.call_dispatch_room_cleanup();';
    END IF;
  END IF;
END;
$migration$;
