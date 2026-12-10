-- Harden public order lookup: reject read-only GET RPC calls (they cannot safely
-- consume a rate-limit counter), and rate-limit anonymous callers only by the
-- trusted Cloudflare client-IP header. Never trust client-supplied X-Forwarded-For.
CREATE OR REPLACE FUNCTION private.take_paycode_limit()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'pg_temp'
AS $function$
DECLARE
  v_headers json := '{}'::json;
  v_ip text;
  v_user uuid;
  v_key text;
  v_hits integer;
BEGIN
  IF current_setting('transaction_read_only', true) = 'on' THEN
    RAISE EXCEPTION 'Le suivi de commande doit être demandé en POST.'
      USING ERRCODE = '25006';
  END IF;

  BEGIN
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  EXCEPTION WHEN others THEN
    v_headers := '{}'::json;
  END;

  v_user := auth.uid();
  v_ip := nullif(btrim(v_headers->>'cf-connecting-ip'), '');

  IF v_ip IS NOT NULL THEN
    BEGIN
      v_ip := host(v_ip::inet);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Origine de requête invalide.' USING ERRCODE = '22023';
    END;
    v_key := 'paycode:ip:' || md5(v_ip);
  ELSIF v_user IS NOT NULL THEN
    v_key := 'paycode:user:' || v_user::text;
  ELSE
    -- Fail closed for anonymous traffic if the trusted edge IP is unavailable.
    RAISE EXCEPTION 'Le suivi de commande est temporairement indisponible.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO private.rpc_limits AS rl(key, window_start, hits)
  VALUES (v_key, now(), 1)
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN rl.window_start < now() - interval '10 minutes' THEN 1 ELSE rl.hits + 1 END,
    window_start = CASE WHEN rl.window_start < now() - interval '10 minutes' THEN now() ELSE rl.window_start END
  RETURNING hits INTO v_hits;

  IF v_hits > 3 THEN
    RAISE EXCEPTION 'Trop de tentatives. Réessayez dans 10 minutes.' USING ERRCODE = 'P0001';
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION private.take_paycode_limit() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.order_by_paycode(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  res jsonb;
BEGIN
  -- A GET request runs in a read-only transaction and must never bypass the
  -- write-based limiter. The helper repeats this check as defense in depth.
  IF current_setting('transaction_read_only', true) = 'on' THEN
    RAISE EXCEPTION 'Le suivi de commande doit être demandé en POST.'
      USING ERRCODE = '25006';
  END IF;

  PERFORM private.take_paycode_limit();

  IF p_code IS NULL OR p_code !~ '^[0-9]{8}$' THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'number', o.number,
    'status', o.status,
    'payment_status', o.payment_status,
    'payment_method', o.payment_method,
    'total_cents', o.total_cents,
    'shipping_cents', o.shipping_cents,
    'created_at', o.created_at,
    'shop', s.name,
    'shop_city', s.city,
    'mine', o.buyer_id = auth.uid(),
    'items', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'title', i.title, 'variant', i.variant_label, 'qty', i.qty,
        'line_total_cents', i.line_total_cents, 'image', i.image_path
      )), '[]'::jsonb)
      FROM public.order_items AS i WHERE i.order_id = o.id
    )
  )
  INTO res
  FROM public.orders AS o
  JOIN public.shops AS s ON s.id = o.shop_id
  WHERE o.pay_code = p_code
  LIMIT 1;

  RETURN res;
END
$function$;

REVOKE ALL ON FUNCTION public.order_by_paycode(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.order_by_paycode(text) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.order_by_paycode(text) IS
'Public order lookup by 8-digit pay code. POST only; three attempts per trusted client IP (or authenticated user fallback) per 10-minute window. Anonymous requests fail closed when Cloudflare client IP is unavailable.';
