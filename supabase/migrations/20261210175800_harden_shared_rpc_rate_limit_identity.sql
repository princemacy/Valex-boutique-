CREATE OR REPLACE FUNCTION private.take_limit(
  p_bucket text,
  p_max integer,
  p_window interval DEFAULT interval '10 minutes'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'pg_temp'
AS $function$
DECLARE
  hdr json := '{}'::json;
  v_ip text;
  v_user uuid;
  k text;
  n integer;
BEGIN
  -- RLS predicates and SELECT requests run in READ ONLY transactions.
  -- Keep the historical behavior: rate-limit writes are skipped for reads.
  IF current_setting('transaction_read_only', true) = 'on' THEN
    RETURN;
  END IF;

  BEGIN
    hdr := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  EXCEPTION WHEN others THEN
    hdr := '{}'::json;
  END;

  v_user := auth.uid();
  v_ip := nullif(btrim(hdr->>'cf-connecting-ip'), '');

  IF v_ip IS NOT NULL THEN
    -- Trust only the Cloudflare edge header. Never accept client-controlled
    -- X-Forwarded-For as an identity for rate limiting.
    BEGIN
      v_ip := host(v_ip::inet);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Origine de requête invalide.'
        USING ERRCODE = '22023';
    END;
    -- Hash the normalized IP to avoid storing raw addresses in rpc_limits.
    k := 'ip:' || md5(v_ip);
  ELSIF v_user IS NOT NULL THEN
    k := 'user:' || v_user::text;
  ELSE
    -- Shared fallback prevents anonymous callers from evading limits by
    -- rotating forged forwarding headers when the trusted edge IP is absent.
    k := 'anon';
  END IF;

  INSERT INTO private.rpc_limits AS rl(key, window_start, hits)
  VALUES (p_bucket || ':' || k, now(), 1)
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN rl.window_start < now() - p_window THEN 1 ELSE rl.hits + 1 END,
    window_start = CASE WHEN rl.window_start < now() - p_window THEN now() ELSE rl.window_start END
  RETURNING hits INTO n;

  IF n > p_max THEN
    RAISE EXCEPTION 'Trop de demandes. Réessayez dans quelques minutes.';
  END IF;
END
$function$;
