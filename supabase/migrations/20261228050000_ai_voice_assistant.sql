-- VAlex voice assistant: bounded, server-settled transcription sessions.
-- Audio and transcripts are never persisted; only timing and accounting metadata are retained.

CREATE TABLE IF NOT EXISTS public.ai_voice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assistant_mode text NOT NULL CHECK (assistant_mode IN ('buyer', 'seller')),
  ticket_hash text NOT NULL UNIQUE CHECK (ticket_hash ~ '^[a-f0-9]{64}$'),
  hold_id uuid REFERENCES public.credit_holds(id),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'active', 'completed', 'failed', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  started_at timestamptz,
  finished_at timestamptz,
  used_ms integer NOT NULL DEFAULT 0 CHECK (used_ms >= 0 AND used_ms <= 60000),
  audio_bytes bigint NOT NULL DEFAULT 0 CHECK (audio_bytes >= 0 AND audio_bytes <= 1920000),
  charged_credits integer NOT NULL DEFAULT 0 CHECK (charged_credits IN (0, 1)),
  quota_used boolean NOT NULL DEFAULT false,
  quota_reserved boolean NOT NULL DEFAULT false,
  quota_subscription_id uuid REFERENCES public.pro_subscriptions(id),
  quota_owner_id uuid REFERENCES public.profiles(id),
  quota_day date,
  error_code text
);

CREATE INDEX IF NOT EXISTS ai_voice_sessions_user_status_expiry_idx
  ON public.ai_voice_sessions (user_id, status, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS ai_voice_sessions_one_open_per_user_idx
  ON public.ai_voice_sessions (user_id)
  WHERE status IN ('reserved', 'active');

ALTER TABLE public.ai_voice_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_voice_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_voice_sessions TO service_role;

-- One bounded voice turn reserves one existing credit before any audio is sent.
-- Eligible Pro voice_min quota is consumed at settlement and releases this hold.
INSERT INTO public.credit_costs (code, side, kind, label, cost_min, cost_max, active)
VALUES
  ('buyer_voice_minute', 'buyer', 'chat', 'Dictée vocale VAlex (jusqu’à 60 secondes)', 1, 1, true),
  ('seller_voice_minute', 'seller', 'chat', 'Dictée vocale VAlex (jusqu’à 60 secondes)', 1, 1, true)
ON CONFLICT (code) DO UPDATE
SET side = EXCLUDED.side,
    kind = EXCLUDED.kind,
    label = EXCLUDED.label,
    cost_min = EXCLUDED.cost_min,
    cost_max = EXCLUDED.cost_max,
    active = EXCLUDED.active;

CREATE OR REPLACE FUNCTION public.svc_ai_voice_session_settle(
  p_session_id uuid,
  p_success boolean,
  p_used_ms integer,
  p_audio_bytes bigint,
  p_error_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  s public.ai_voice_sessions%ROWTYPE;
  v_billable boolean;
  v_quota jsonb;
  v_settlement jsonb;
  v_quota_used boolean := false;
  v_quota_refunded boolean := false;
  v_rows integer := 0;
  v_charged integer := 0;
  v_status text;
BEGIN
  SELECT * INTO s
  FROM public.ai_voice_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unknown_voice_session');
  END IF;

  IF s.status IN ('completed', 'failed', 'expired') THEN
    RETURN jsonb_build_object(
      'ok', true, 'replayed', true, 'status', s.status,
      'charged_credits', s.charged_credits, 'quota_used', s.quota_used
    );
  END IF;

  v_billable := coalesce(p_success, false)
    AND greatest(coalesce(p_used_ms, 0), 0) > 0
    AND greatest(coalesce(p_audio_bytes, 0), 0) > 0;

  IF v_billable THEN
    IF s.quota_reserved THEN
      v_quota_used := true;
      v_settlement := jsonb_build_object('ok', true, 'status', 'pro_quota_reserved');
    ELSE
      v_settlement := public.svc_credit_capture(s.hold_id);
      v_charged := 1;
    END IF;
    v_status := 'completed';
  ELSE
    IF s.quota_reserved THEN
      UPDATE public.pro_quotas
         SET used = used - 1
       WHERE subscription_id = s.quota_subscription_id
         AND metric = 'voice_min'
         AND used > 0;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN
        RAISE EXCEPTION 'voice_pro_quota_refund_failed';
      END IF;

      UPDATE public.ai_usage
         SET n = n - 1
       WHERE user_id = s.quota_owner_id
         AND day = s.quota_day
         AND task = 'pro_voice_min:' || s.quota_subscription_id::text
         AND n > 0;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN
        RAISE EXCEPTION 'voice_pro_daily_quota_refund_failed';
      END IF;

      DELETE FROM public.ai_usage
       WHERE user_id = s.quota_owner_id
         AND day = s.quota_day
         AND task = 'pro_voice_min:' || s.quota_subscription_id::text
         AND n = 0;
      v_quota_refunded := true;
      v_settlement := jsonb_build_object('ok', true, 'status', 'quota_refunded');
    ELSE
      v_settlement := public.svc_credit_release(
        s.hold_id,
        CASE WHEN coalesce(p_error_code, '') = 'expired' THEN 'voice_expired' ELSE 'voice_failed' END
      );
    END IF;
    v_status := CASE WHEN coalesce(p_error_code, '') = 'expired' THEN 'expired' ELSE 'failed' END;
  END IF;

  IF NOT coalesce((v_settlement->>'ok')::boolean, false) THEN
    RAISE EXCEPTION 'voice_credit_settlement_failed';
  END IF;

  UPDATE public.ai_voice_sessions
  SET status = v_status,
      used_ms = least(greatest(coalesce(p_used_ms, 0), 0), 60000),
      audio_bytes = least(greatest(coalesce(p_audio_bytes, 0), 0), 1920000),
      charged_credits = v_charged,
      quota_used = v_quota_used,
      quota_reserved = CASE WHEN v_quota_refunded THEN false ELSE s.quota_reserved END,
      error_code = nullif(left(coalesce(p_error_code, ''), 40), ''),
      finished_at = now()
  WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'ok', true,
    'replayed', false,
    'status', v_status,
    'charged_credits', v_charged,
    'quota_used', v_quota_used
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.svc_ai_voice_session_start(
  p_user uuid,
  p_mode text,
  p_ticket_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  stale record;
  v_op text;
  v_idem text;
  v_reserve jsonb;
  v_quota jsonb;
  v_session uuid;
  v_hold_id uuid;
  v_quota_reserved boolean := false;
  v_quota_subscription_id uuid;
  v_quota_owner_id uuid;
  v_quota_day date;
BEGIN
  IF p_user IS NULL OR p_mode IS NULL OR p_mode NOT IN ('buyer', 'seller')
     OR p_ticket_hash IS NULL OR p_ticket_hash IS NULL OR p_ticket_hash !~ '^[a-f0-9]{64}
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || ':voice', 0));

  -- Release any abandoned reservation before creating another session.
  FOR stale IN
    SELECT id
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at <= now()
    FOR UPDATE
  LOOP
    PERFORM public.svc_ai_voice_session_settle(stale.id, false, 0, 0, 'expired');
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at > now()
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'voice_session_exists');
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND is_blocked) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_suspended');
  END IF;

  IF p_mode = 'seller'
     AND NOT EXISTS (SELECT 1 FROM public.shops WHERE owner_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_shop');
  END IF;

  -- Prefer an already-included Pro voice_min quota. Otherwise reserve one
  -- normal chat credit; the client never chooses the billing path.
  v_quota := public.svc_pro_quota_consume(p_user, 'voice_min', 1);
  IF coalesce((v_quota->>'ok')::boolean, false) THEN
    v_quota_reserved := true;
    v_quota_subscription_id := (v_quota->>'subscription_id')::uuid;
    SELECT owner_id INTO v_quota_owner_id
      FROM public.pro_subscriptions
     WHERE id = v_quota_subscription_id;
    IF v_quota_owner_id IS NULL THEN
      RAISE EXCEPTION 'voice_pro_quota_owner_missing';
    END IF;
    v_quota_day := (now() AT TIME ZONE 'America/Port-au-Prince')::date;
  ELSE
    v_op := CASE WHEN p_mode = 'seller' THEN 'seller_voice_minute' ELSE 'buyer_voice_minute' END;
    v_idem := 'voice:' || p_ticket_hash;
    v_reserve := public.svc_credit_reserve(
      p_user, p_mode, 'chat', v_op, v_idem, 1
    );
    IF NOT coalesce((v_reserve->>'ok')::boolean, false) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', coalesce(v_reserve->>'error', 'credit_reservation_failed'),
        'available', v_reserve->'available',
        'cost', v_reserve->'cost'
      );
    END IF;
    v_hold_id := (v_reserve->>'hold_id')::uuid;
  END IF;

  INSERT INTO public.ai_voice_sessions (
    user_id, assistant_mode, ticket_hash, hold_id, status, expires_at,
    quota_reserved, quota_subscription_id, quota_owner_id, quota_day
  )
  VALUES (
    p_user, p_mode, p_ticket_hash, v_hold_id,
    'reserved', now() + interval '60 seconds',
    v_quota_reserved, v_quota_subscription_id, v_quota_owner_id, v_quota_day
  )
  RETURNING id INTO v_session;

  RETURN jsonb_build_object(
    'ok', true,
    'session_id', v_session,
    'expires_at', now() + interval '60 seconds',
    'max_duration_seconds', 60,
    'reserved_credits', CASE WHEN v_quota_reserved THEN 0 ELSE 1 END,
    'pro_quota_reserved', v_quota_reserved
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  TO service_role;
 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_voice_request');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || ':voice', 0));

  -- Release any abandoned reservation before creating another session.
  FOR stale IN
    SELECT id
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at <= now()
    FOR UPDATE
  LOOP
    PERFORM public.svc_ai_voice_session_settle(stale.id, false, 0, 0, 'expired');
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at > now()
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'voice_session_exists');
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND is_blocked) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_suspended');
  END IF;

  IF p_mode = 'seller'
     AND NOT EXISTS (SELECT 1 FROM public.shops WHERE owner_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_shop');
  END IF;

  v_op := CASE WHEN p_mode = 'seller' THEN 'seller_voice_minute' ELSE 'buyer_voice_minute' END;
  v_idem := 'voice:' || p_ticket_hash;

  v_reserve := public.svc_credit_reserve(
    p_user, p_mode, 'chat', v_op, v_idem, 1
  );

  IF NOT coalesce((v_reserve->>'ok')::boolean, false) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', coalesce(v_reserve->>'error', 'credit_reservation_failed'),
      'available', v_reserve->'available',
      'cost', v_reserve->'cost'
    );
  END IF;

  INSERT INTO public.ai_voice_sessions (
    user_id, assistant_mode, ticket_hash, hold_id, status, expires_at
  )
  VALUES (
    p_user, p_mode, p_ticket_hash, (v_reserve->>'hold_id')::uuid,
    'reserved', now() + interval '60 seconds'
  )
  RETURNING id INTO v_session;

  RETURN jsonb_build_object(
    'ok', true,
    'session_id', v_session,
    'expires_at', now() + interval '60 seconds',
    'max_duration_seconds', 60,
    'reserved_credits', 1
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  TO service_role;
 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_voice_request');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text || ':voice', 0));

  -- Release any abandoned reservation before creating another session.
  FOR stale IN
    SELECT id
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at <= now()
    FOR UPDATE
  LOOP
    PERFORM public.svc_ai_voice_session_settle(stale.id, false, 0, 0, 'expired');
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.ai_voice_sessions
    WHERE user_id = p_user
      AND status IN ('reserved', 'active')
      AND expires_at > now()
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'voice_session_exists');
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user AND is_blocked) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_suspended');
  END IF;

  IF p_mode = 'seller'
     AND NOT EXISTS (SELECT 1 FROM public.shops WHERE owner_id = p_user) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_shop');
  END IF;

  -- Prefer an already-included Pro voice_min quota. Otherwise reserve one
  -- normal chat credit; the client never chooses the billing path.
  v_quota := public.svc_pro_quota_consume(p_user, 'voice_min', 1);
  IF coalesce((v_quota->>'ok')::boolean, false) THEN
    v_quota_reserved := true;
    v_quota_subscription_id := (v_quota->>'subscription_id')::uuid;
    SELECT owner_id INTO v_quota_owner_id
      FROM public.pro_subscriptions
     WHERE id = v_quota_subscription_id;
    IF v_quota_owner_id IS NULL THEN
      RAISE EXCEPTION 'voice_pro_quota_owner_missing';
    END IF;
    v_quota_day := (now() AT TIME ZONE 'America/Port-au-Prince')::date;
  ELSE
    v_op := CASE WHEN p_mode = 'seller' THEN 'seller_voice_minute' ELSE 'buyer_voice_minute' END;
    v_idem := 'voice:' || p_ticket_hash;
    v_reserve := public.svc_credit_reserve(
      p_user, p_mode, 'chat', v_op, v_idem, 1
    );
    IF NOT coalesce((v_reserve->>'ok')::boolean, false) THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', coalesce(v_reserve->>'error', 'credit_reservation_failed'),
        'available', v_reserve->'available',
        'cost', v_reserve->'cost'
      );
    END IF;
    v_hold_id := (v_reserve->>'hold_id')::uuid;
  END IF;

  INSERT INTO public.ai_voice_sessions (
    user_id, assistant_mode, ticket_hash, hold_id, status, expires_at,
    quota_reserved, quota_subscription_id, quota_owner_id, quota_day
  )
  VALUES (
    p_user, p_mode, p_ticket_hash, v_hold_id,
    'reserved', now() + interval '60 seconds',
    v_quota_reserved, v_quota_subscription_id, v_quota_owner_id, v_quota_day
  )
  RETURNING id INTO v_session;

  RETURN jsonb_build_object(
    'ok', true,
    'session_id', v_session,
    'expires_at', now() + interval '60 seconds',
    'max_duration_seconds', 60,
    'reserved_credits', CASE WHEN v_quota_reserved THEN 0 ELSE 1 END,
    'pro_quota_reserved', v_quota_reserved
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_settle(uuid, boolean, integer, bigint, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.svc_ai_voice_session_start(uuid, text, text)
  TO service_role;
