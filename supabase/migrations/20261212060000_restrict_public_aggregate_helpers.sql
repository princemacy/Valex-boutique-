-- Prevent public aggregate RPCs from revealing private shop or product metrics.
CREATE OR REPLACE FUNCTION public.product_sold(pid uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM private.take_limit('rls_product_sold', 15000, interval '10 minutes');
  IF pid IS NULL OR NOT public.product_visible(pid) THEN
    RETURN 0;
  END IF;
  RETURN COALESCE((
    SELECT sum(oi.qty)::bigint
    FROM public.order_items AS oi
    JOIN public.orders AS o ON o.id = oi.order_id
    WHERE oi.product_id = pid
      AND o.status = 'delivered'
  ), 0);
END
$function$;


CREATE OR REPLACE FUNCTION public.want_count(p uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM private.take_limit('want_count', 300, interval '10 minutes');
  IF p IS NULL OR NOT public.product_visible(p) THEN
    RETURN 0;
  END IF;
  RETURN (SELECT count(*) FROM public.product_wants WHERE product_id = p);
END
$function$;


CREATE OR REPLACE FUNCTION public.follower_count(s uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM private.take_limit('follower_count', 300, interval '10 minutes');
  IF s IS NULL OR (
    NOT public.shop_is_public(s)
    AND NOT public.owns_shop(s)
    AND NOT public.is_admin()
  ) THEN
    RETURN 0;
  END IF;
  RETURN (SELECT count(*) FROM public.follows WHERE shop_id = s);
END
$function$;


CREATE OR REPLACE FUNCTION public.shop_level(s uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  dl int;
  fl int;
  cx int;
  rate numeric;
  rt numeric;
  rn bigint;
  ver boolean;
  since timestamptz;
  stk int;
  stk12 int;
  acc numeric;
  lvl int := 1;
  T text[] := ARRAY[
    'Nouveau vendeur',
    'Vendeur prometteur',
    'Vendeur expérimenté',
    'Vendeur de confiance',
    'Vendeur d''élite',
    'Maître vendeur',
    'Légende VAlex'
  ];
  need jsonb;
  nxt int;
BEGIN
  PERFORM private.take_limit('shop_level', 120, interval '10 minutes');
  IF s IS NULL OR (
    NOT public.shop_is_public(s)
    AND NOT public.owns_shop(s)
    AND NOT public.is_admin()
  ) THEN
    RETURN NULL;
  END IF;

  SELECT
    count(*) FILTER (WHERE status = 'delivered'),
    count(*) FILTER (WHERE status = 'cancelled'
      AND (confirmed_at IS NOT NULL OR cancel_reason ILIKE '%vendeur%')),
    count(*) FILTER (WHERE status = 'cancelled'
      AND NOT (confirmed_at IS NOT NULL OR coalesce(cancel_reason, '') ILIKE '%vendeur%'))
  INTO dl, fl, cx
  FROM public.orders
  WHERE shop_id = s;

  rate := CASE WHEN dl + fl = 0 THEN NULL ELSE round(100.0 * dl / (dl + fl)) END;

  SELECT avg, n INTO rt, rn FROM public.shop_rating(s);
  SELECT is_verified, created_at INTO ver, since FROM public.shops WHERE id = s;
  SELECT
    count(*) FILTER (WHERE expires_at > now()),
    count(*) FILTER (WHERE created_at > now() - interval '12 months')
  INTO stk, stk12
  FROM public.strikes WHERE shop_id = s;
  SELECT round(avg(extract(epoch FROM (confirmed_at - created_at)) / 3600)::numeric, 1)
  INTO acc
  FROM public.orders WHERE shop_id = s AND confirmed_at IS NOT NULL;

  IF dl >= 5 AND coalesce(rate, 0) >= 80 THEN lvl := 2; END IF;
  IF lvl = 2 AND dl >= 25 AND rate >= 90 THEN lvl := 3; END IF;
  IF lvl = 3 AND dl >= 60 AND rate >= 93 AND ver AND stk = 0 THEN lvl := 4; END IF;
  IF lvl = 4 AND dl >= 150 AND rate >= 95 AND coalesce(rt, 0) >= 4.5 THEN lvl := 5; END IF;
  IF lvl = 5 AND dl >= 300 AND rate >= 96 AND coalesce(rt, 0) >= 4.6
     AND since < now() - interval '6 months' AND stk12 = 0 THEN lvl := 6; END IF;
  IF lvl = 6 AND dl >= 600 AND rate >= 97 AND coalesce(rt, 0) >= 4.7
     AND since < now() - interval '12 months' AND coalesce(acc, 99) <= 6 THEN lvl := 7; END IF;

  nxt := least(lvl + 1, 7);
  need := CASE nxt
    WHEN 2 THEN jsonb_build_object('livrees', 5, 'reussite', 80)
    WHEN 3 THEN jsonb_build_object('livrees', 25, 'reussite', 90)
    WHEN 4 THEN jsonb_build_object('livrees', 60, 'reussite', 93, 'identite', true, 'aucune_faute', true)
    WHEN 5 THEN jsonb_build_object('livrees', 150, 'reussite', 95, 'note', 4.5)
    WHEN 6 THEN jsonb_build_object('livrees', 300, 'reussite', 96, 'note', 4.6, 'mois', 6, 'aucune_faute_12_mois', true)
    ELSE jsonb_build_object('livrees', 600, 'reussite', 97, 'note', 4.7, 'mois', 12, 'accepte_en_heures', 6)
  END;

  RETURN jsonb_build_object(
    'level', lvl,
    'title', T[lvl],
    'next_title', CASE WHEN lvl < 7 THEN T[nxt] END,
    'next', CASE WHEN lvl < 7 THEN need END,
    'delivered', dl,
    'failed', fl,
    'cancelled', cx,
    'success_rate', rate,
    'rating', rt,
    'reviews', rn,
    'verified', coalesce(ver, false),
    'badge', lvl = 7
  );
END
$function$;


CREATE OR REPLACE FUNCTION public.shop_trust(s uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_can_view_internal boolean := auth.uid() IS NOT NULL
    AND (public.owns_shop(s) OR public.is_admin());
BEGIN
  PERFORM private.take_limit('shop_trust', 120, interval '10 minutes');
  IF s IS NULL OR (NOT public.shop_is_public(s) AND NOT v_can_view_internal) THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'verified', (SELECT is_verified FROM public.shops WHERE id = s),
    'verified_at', (SELECT max(decided_at) FROM public.verification_requests WHERE shop_id = s AND status = 'approved'),
    'strikes', CASE WHEN v_can_view_internal
      THEN (SELECT count(*) FROM public.strikes WHERE shop_id = s AND expires_at > now())
      ELSE NULL END,
    'accept_hours', (SELECT round(avg(extract(epoch FROM (confirmed_at - created_at)) / 3600)::numeric, 1)
                     FROM public.orders WHERE shop_id = s AND confirmed_at IS NOT NULL),
    'delivered', (SELECT count(*) FROM public.orders WHERE shop_id = s AND status = 'delivered'),
    'cancel_rate', (SELECT CASE WHEN count(*) = 0 THEN NULL
                         ELSE round(100.0 * count(*) FILTER (WHERE status = 'cancelled') / count(*))
                    END FROM public.orders WHERE shop_id = s),
    'since', (SELECT created_at FROM public.shops WHERE id = s),
    'return_policy', (SELECT return_policy FROM public.shops WHERE id = s)
  );
END
$function$;


CREATE OR REPLACE FUNCTION public.public_profile(p_username text)
 RETURNS TABLE(username text, display_name text, avatar_url text, profile_type text, follower_count bigint, following_count bigint, has_shop boolean, shop_name text, shop_slug text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
BEGIN
  PERFORM private.take_limit('public_profile', 300, interval '10 minutes');
  IF p_username IS NULL OR length(trim(p_username)) < 3 OR length(trim(p_username)) > 24 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.username::text,
    COALESCE(
      NULLIF(trim(concat_ws(' ', NULLIF(p.first_name, ''), NULLIF(p.last_name, ''))), ''),
      p.username
    )::text,
    p.avatar_url::text,
    CASE WHEN sh.id IS NOT NULL AND sh.is_active AND sh.status::text = 'approved' THEN 'shop' ELSE 'buyer' END::text,
    CASE
      WHEN sh.id IS NOT NULL AND sh.is_active AND sh.status::text = 'approved'
        THEN (SELECT count(*) FROM public.follows f WHERE f.shop_id = sh.id)
      ELSE 0::bigint
    END,
    CASE
      WHEN sh.id IS NULL
        THEN (SELECT count(*) FROM public.follows f WHERE f.user_id = p.id)
      ELSE 0::bigint
    END,
    (sh.id IS NOT NULL AND sh.is_active AND sh.status::text = 'approved'),
    CASE WHEN sh.is_active AND sh.status::text = 'approved' THEN sh.name::text ELSE NULL::text END,
    CASE WHEN sh.is_active AND sh.status::text = 'approved' THEN sh.slug::text ELSE NULL::text END
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT s.id, s.name, s.slug, s.status, s.is_active
    FROM public.shops s
    WHERE s.owner_id = p.id
    ORDER BY s.created_at DESC
    LIMIT 1
  ) sh ON true
  WHERE lower(p.username) = lower(trim(p_username))
    AND NOT p.is_blocked
  LIMIT 1;
END
$function$;


COMMENT ON FUNCTION public.product_sold(uuid) IS
  'Public sales aggregate only for visible products; owners/admins may inspect their own hidden products.';
COMMENT ON FUNCTION public.want_count(uuid) IS
  'Public demand aggregate only for visible products; owners/admins may inspect their own hidden products.';
COMMENT ON FUNCTION public.follower_count(uuid) IS
  'Follower count only for public shops or the shop owner/admin.';
COMMENT ON FUNCTION public.shop_level(uuid) IS
  'Shop level metrics only for public shops or the shop owner/admin.';
COMMENT ON FUNCTION public.shop_trust(uuid) IS
  'Trust metrics only for public shops or the shop owner/admin.';
COMMENT ON FUNCTION public.public_profile(text) IS
  'Public profile never reveals the existence of an unapproved or inactive shop.';
