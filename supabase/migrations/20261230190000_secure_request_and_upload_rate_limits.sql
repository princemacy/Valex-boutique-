-- Defense in depth: global write-RPC budgets and per-user/per-IP upload quotas.
-- This does not replace Cloudflare network DDoS protection or limit direct read-only
-- PostgREST SELECT traffic; it protects Worker entry points, protected write RPCs,
-- Storage INSERT/UPDATE policies, and R2 upload routes.
BEGIN;

CREATE OR REPLACE FUNCTION private.consume_rate_window(
  p_key text,
  p_limit integer,
  p_period text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'pg_temp'
AS $function$
DECLARE
  v_window_start timestamptz;
  v_hits integer;
BEGIN
  IF p_key IS NULL OR length(p_key) > 200 OR p_limit < 1 THEN
    RAISE EXCEPTION 'Paramètres de limitation invalides.' USING ERRCODE = '22023';
  END IF;

  CASE p_period
    WHEN 'minute' THEN
      v_window_start := date_trunc('minute', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    WHEN 'hour' THEN
      v_window_start := date_trunc('hour', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    WHEN 'day' THEN
      v_window_start := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    ELSE
      RAISE EXCEPTION 'Fenêtre de limitation inconnue.' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO private.rpc_limits AS rl(key, window_start, hits)
  VALUES (p_key, v_window_start, 1)
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN rl.window_start = v_window_start THEN rl.hits + 1 ELSE 1 END,
    window_start = v_window_start
  RETURNING hits INTO v_hits;

  IF v_hits > p_limit THEN
    RAISE SQLSTATE 'PT429'
      USING MESSAGE = 'Trop de demandes. Réessayez plus tard.',
            DETAIL = 'La limite de sécurité a été atteinte pour cette période.',
            HINT = 'Attendez la fin de la période avant de réessayer.';
  END IF;

  RETURN v_hits;
END
$function$;

REVOKE ALL ON FUNCTION private.consume_rate_window(text, integer, text) FROM PUBLIC, anon, authenticated;

-- The existing per-operation limits remain intact. These additional budgets apply
-- only to non-service-role write RPCs which already call private.take_limit().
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
  v_role text;
  k text;
  n integer;
  v_ip_hash text;
BEGIN
  -- Preserve the existing behavior for read-only RPC/SELECT transactions.
  IF current_setting('transaction_read_only', true) = 'on' THEN
    RETURN;
  END IF;

  BEGIN
    hdr := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  EXCEPTION WHEN others THEN
    hdr := '{}'::json;
  END;

  v_user := auth.uid();
  v_role := auth.role();
  v_ip := nullif(btrim(hdr->>'cf-connecting-ip'), '');

  IF v_ip IS NOT NULL THEN
    BEGIN
      v_ip := host(v_ip::inet);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Origine de requête invalide.' USING ERRCODE = '22023';
    END;
    v_ip_hash := md5(v_ip);
    k := 'ip:' || v_ip_hash;
  ELSIF v_user IS NOT NULL THEN
    k := 'user:' || v_user::text;
  ELSE
    k := 'anon';
  END IF;

  -- Internal jobs and trusted service-role automations are deliberately excluded
  -- from the new aggregate budgets so they cannot lock out customer traffic.
  IF v_role IS DISTINCT FROM 'service_role' THEN
    IF v_user IS NOT NULL THEN
      PERFORM private.consume_rate_window('api:user:' || v_user::text || ':minute', 120, 'minute');
      PERFORM private.consume_rate_window('api:user:' || v_user::text || ':hour', 900, 'hour');
      PERFORM private.consume_rate_window('api:user:' || v_user::text || ':day', 3000, 'day');
    ELSIF v_ip_hash IS NULL THEN
      PERFORM private.consume_rate_window('api:anonymous:minute', 120, 'minute');
      PERFORM private.consume_rate_window('api:anonymous:hour', 600, 'hour');
      PERFORM private.consume_rate_window('api:anonymous:day', 2000, 'day');
    END IF;

    IF v_ip_hash IS NOT NULL THEN
      PERFORM private.consume_rate_window('api:ip:' || v_ip_hash || ':minute', 900, 'minute');
      PERFORM private.consume_rate_window('api:ip:' || v_ip_hash || ':hour', 6000, 'hour');
      PERFORM private.consume_rate_window('api:ip:' || v_ip_hash || ':day', 20000, 'day');
    END IF;
  END IF;

  -- Keep the original per-operation rolling-window limiter unchanged.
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

CREATE OR REPLACE FUNCTION private.consume_upload_quota(
  p_bucket text,
  p_user_id uuid,
  p_include_ip boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_role text := auth.role();
  v_headers json := '{}'::json;
  v_ip text;
  v_ip_hash text;
  v_user_minute integer;
  v_user_hour integer;
  v_user_day integer;
BEGIN
  -- Service-role jobs are not customer uploads and must not consume user quotas.
  IF v_role = 'service_role' THEN
    RETURN;
  END IF;

  IF p_user_id IS NULL THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentification requise pour envoyer un fichier.';
  END IF;

  CASE p_bucket
    WHEN 'chat-media', 'message-attachments' THEN
      v_user_minute := 12; v_user_hour := 50; v_user_day := 100;
    WHEN 'chat-status' THEN
      v_user_minute := 3; v_user_hour := 10; v_user_day := 30;
    WHEN 'support-attachments' THEN
      v_user_minute := 3; v_user_hour := 10; v_user_day := 30;
    WHEN 'id-docs', 'courier-docs' THEN
      v_user_minute := 2; v_user_hour := 6; v_user_day := 20;
    WHEN 'profile-avatars' THEN
      v_user_minute := 3; v_user_hour := 10; v_user_day := 20;
    WHEN 'relay-photos' THEN
      v_user_minute := 8; v_user_hour := 30; v_user_day := 100;
    WHEN 'challenge-evidence' THEN
      v_user_minute := 3; v_user_hour := 10; v_user_day := 20;
    WHEN 'video-post' THEN
      v_user_minute := 2; v_user_hour := 8; v_user_day := 20;
    WHEN 'product-images', 'shop-logos', 'media-staging' THEN
      v_user_minute := 10; v_user_hour := 40; v_user_day := 80;
    WHEN 'product-videos', 'video-staging' THEN
      v_user_minute := 4; v_user_hour := 12; v_user_day := 30;
    ELSE
      RAISE EXCEPTION 'Bucket non autorisé pour ce quota.' USING ERRCODE = '22023';
  END CASE;

  -- Global user budget across upload categories.
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':all:minute', 25, 'minute');
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':all:hour', 100, 'hour');
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':all:day', 200, 'day');

  -- Per-user, per-bucket budgets.
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':' || p_bucket || ':minute', v_user_minute, 'minute');
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':' || p_bucket || ':hour', v_user_hour, 'hour');
  PERFORM private.consume_rate_window('upl:user:' || p_user_id::text || ':' || p_bucket || ':day', v_user_day, 'day');

  -- Direct Storage requests expose Cloudflare's trusted cf-connecting-ip header.
  -- Worker-originated R2 requests use p_include_ip=false because their upstream
  -- request may share an egress IP; the Worker applies its own per-client IP limit.
  IF p_include_ip THEN
    BEGIN
      v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
      v_ip := nullif(btrim(v_headers->>'cf-connecting-ip'), '');
    EXCEPTION WHEN others THEN
      v_ip := NULL;
    END;

    IF v_ip IS NOT NULL THEN
      BEGIN
        v_ip_hash := md5(host(v_ip::inet));
      EXCEPTION WHEN others THEN
        RAISE EXCEPTION 'Origine de requête invalide.' USING ERRCODE = '22023';
      END;

      -- Generous IP ceilings account for customers sharing mobile-carrier,
      -- household, school and business connections.
      PERFORM private.consume_rate_window('upl:ip:' || v_ip_hash || ':all:minute', 300, 'minute');
      PERFORM private.consume_rate_window('upl:ip:' || v_ip_hash || ':all:hour', 1800, 'hour');
      PERFORM private.consume_rate_window('upl:ip:' || v_ip_hash || ':all:day', 5000, 'day');
    END IF;
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION private.consume_upload_quota(text, uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_storage_upload_quota(p_bucket text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentification requise pour envoyer un fichier.';
  END IF;
  PERFORM private.consume_upload_quota(p_bucket, v_user, true);
  RETURN true;
END
$function$;

CREATE OR REPLACE FUNCTION public.consume_worker_upload_quota(p_bucket text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE SQLSTATE 'PT401' USING MESSAGE = 'Authentification requise pour envoyer un fichier.';
  END IF;
  PERFORM private.consume_upload_quota(p_bucket, v_user, false);
  RETURN true;
END
$function$;

REVOKE ALL ON FUNCTION public.consume_storage_upload_quota(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_worker_upload_quota(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_storage_upload_quota(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_worker_upload_quota(text) TO authenticated;

-- Consume quotas on the actual object write, not when a reservation row is created.
-- This ensures failed claims do not burn upload quotas and prevents double counting.
DROP TRIGGER IF EXISTS media_assets_upload_quota_guard ON public.media_assets;
DROP FUNCTION IF EXISTS private.enforce_media_asset_upload_quota();

-- Staged product images and videos require a valid reservation and a server quota.
DROP POLICY IF EXISTS media_staging_owner_insert ON storage.objects;
CREATE POLICY media_staging_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'media-staging'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND public.storage_path_allowed('media-staging', name)
  AND EXISTS (
    SELECT 1 FROM public.media_assets m
    WHERE m.bucket = 'media-staging'
      AND m.storage_path = name
      AND m.uploaded_by = (SELECT auth.uid())
      AND m.status = 'pending'
      AND m.deleted_at IS NULL
      AND (
        public.owns_shop(m.shop_id)
        OR public.is_owner()
        OR public.is_moderator()
        OR private.influencer_shop_has_permission(m.shop_id, 'media.manage')
      )
  )
  AND public.consume_storage_upload_quota('media-staging')
);

DROP POLICY IF EXISTS video_staging_owner_insert ON storage.objects;
CREATE POLICY video_staging_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'video-staging'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND public.storage_path_allowed('video-staging', name)
  AND EXISTS (
    SELECT 1 FROM public.media_assets m
    WHERE m.bucket = 'video-staging'
      AND m.storage_path = name
      AND m.uploaded_by = (SELECT auth.uid())
      AND m.kind = 'video'
      AND m.status = 'pending'
      AND m.deleted_at IS NULL
      AND (
        public.owns_shop(m.shop_id)
        OR public.is_owner()
        OR public.is_moderator()
      )
  )
  AND public.consume_storage_upload_quota('video-staging')
);

-- Direct Storage insert policies: retain every existing ownership/path check and
-- add a server-side quota. A browser cannot bypass these checks by changing JS.
DROP POLICY IF EXISTS "assistance: envoyer piece jointe" ON storage.objects;
CREATE POLICY "assistance: envoyer piece jointe" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'support-attachments'
  AND public.support_ticket_from_path(name) IS NOT NULL
  AND public.can_access_ticket(public.support_ticket_from_path(name))
  AND EXISTS (
    SELECT 1 FROM public.support_tickets t
    WHERE t.id = public.support_ticket_from_path(objects.name)
      AND t.status NOT IN ('resolved', 'closed')
  )
  AND public.consume_storage_upload_quota('support-attachments')
);

DROP POLICY IF EXISTS chat_media_upload ON storage.objects;
CREATE POLICY chat_media_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'chat-media'
  AND CASE
    WHEN name ~* (
      '^' || (auth.uid())::text ||
      '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' ||
      '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|webm|ogg|m4a|mp3|wav|aac|mp4)$'
    )
    THEN public.chat_can_send((split_part(name, '/', 2))::uuid)
         AND public.consume_storage_upload_quota('chat-media')
    ELSE false
  END
);

DROP POLICY IF EXISTS chat_status_upload ON storage.objects;
CREATE POLICY chat_status_upload ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'chat-status'
  AND name ~* (
    '^' || (auth.uid())::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp|mp4|webm)$'
  )
  AND public.consume_storage_upload_quota('chat-status')
);

-- Legacy direct product-videos uploads must have a real media_assets reservation.
-- Existing R2/video-staging uploads continue through their current pipeline.
DROP POLICY IF EXISTS "fichiers: envoi dans son dossier" ON storage.objects;
CREATE POLICY "fichiers: envoi dans son dossier" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'product-videos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1 FROM public.media_assets m
    WHERE m.bucket = 'product-videos'
      AND m.storage_path = objects.name
      AND m.uploaded_by = auth.uid()
      AND m.kind = 'video'
      AND m.status IN ('pending', 'quarantined')
      AND m.deleted_at IS NULL
  )
  AND public.consume_storage_upload_quota('product-videos')
);

DROP POLICY IF EXISTS "identité: envoyer" ON storage.objects;
CREATE POLICY "identité: envoyer" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'id-docs'
  AND (storage.foldername(name))[1] = (auth.uid())::text
  AND public.consume_storage_upload_quota('id-docs')
);

DROP POLICY IF EXISTS "livreurs docs: envoyer" ON storage.objects;
CREATE POLICY "livreurs docs: envoyer" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'courier-docs'
  AND (storage.foldername(name))[1] = (auth.uid())::text
  AND public.consume_storage_upload_quota('courier-docs')
);

DROP POLICY IF EXISTS message_attachments_upload_sender ON storage.objects;
CREATE POLICY message_attachments_upload_sender ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'message-attachments'
  AND split_part(name, '/', 1) = (auth.uid())::text
  AND array_length(string_to_array(name, '/'), 1) = 3
  AND split_part(name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND split_part(name, '/', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webm|ogg|m4a|mp3|wav|aac|xlsx|xls|csv)$'
  AND public.in_conversation((split_part(name, '/', 2))::uuid)
  AND public.consume_storage_upload_quota('message-attachments')
);

DROP POLICY IF EXISTS profile_avatars_insert_own ON storage.objects;
CREATE POLICY profile_avatars_insert_own ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'profile-avatars'
  AND name ~* ('^' || (auth.uid())::text || '/avatar-[0-9a-f]{32}[.]jpg$')
  AND public.consume_storage_upload_quota('profile-avatars')
);

DROP POLICY IF EXISTS relay_photo_up ON storage.objects;
CREATE POLICY relay_photo_up ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'relay-photos'
  AND public.my_relay() IS NOT NULL
  AND name LIKE (public.my_relay())::text || '/%'
  AND lower(storage.extension(name)) = 'jpg'
  AND public.consume_storage_upload_quota('relay-photos')
);

-- Upserts to the legacy video bucket are also counted; normal new video assets
-- are reserved through storage_claim and counted by the media_assets trigger.
DROP POLICY IF EXISTS "fichiers: modif dans son dossier" ON storage.objects;
CREATE POLICY "fichiers: modif dans son dossier" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'product-videos'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.media_assets m
      WHERE m.bucket = objects.bucket_id
        AND m.storage_path = objects.name
        AND public.owns_shop(m.shop_id)
    )
  )
)
WITH CHECK (
  bucket_id = 'product-videos'
  AND (
    (storage.foldername(name))[1] = (SELECT auth.uid())::text
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.media_assets m
      WHERE m.bucket = objects.bucket_id
        AND m.storage_path = objects.name
        AND public.owns_shop(m.shop_id)
    )
  )
  AND public.consume_storage_upload_quota('product-videos')
);

-- R2 endpoints use the authenticated caller's quota. Their client IP is already
-- limited at the Worker edge, avoiding a shared Worker egress IP counter.
COMMENT ON FUNCTION public.consume_storage_upload_quota(text) IS
  'Server-side per-user and per-client-IP upload quota for direct Supabase Storage uploads.';
COMMENT ON FUNCTION public.consume_worker_upload_quota(text) IS
  'Server-side per-user upload quota for authenticated Cloudflare Worker to R2 uploads.';
COMMENT ON FUNCTION private.consume_rate_window(text, integer, text) IS
  'Atomic fixed-window counter used for minute/hour/day rate limits.';

-- Expire only the new security-counter keys; existing legacy RPC counters are untouched.
CREATE INDEX IF NOT EXISTS rpc_limits_security_expiry_idx
  ON private.rpc_limits (window_start)
  WHERE key LIKE 'api:%' OR key LIKE 'upl:%';

DO $schedule$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'valex-security-rate-limit-cleanup'
  ) THEN
    PERFORM cron.schedule(
      'valex-security-rate-limit-cleanup',
      '17 * * * *',
      $cleanup$
        DELETE FROM private.rpc_limits
        WHERE (key LIKE 'api:%' OR key LIKE 'upl:%')
          AND window_start < now() - interval '48 hours';
      $cleanup$
    );
  END IF;
END
$schedule$;

NOTIFY pgrst, 'reload schema';
COMMIT;
