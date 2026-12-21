-- Enforce seller Pro analytics access in PostgreSQL, not only in the browser.
-- The analytics aggregation below is intentionally unchanged from the deployed
-- public.shop_stats(integer) implementation. Only identity, period and Pro guards
-- are hardened.

CREATE OR REPLACE FUNCTION public.shop_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  sid uuid;
  pro boolean := false;
  d integer;
  res jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.'
      USING ERRCODE = '42501';
  END IF;

  d := COALESCE(p_days, 30);

  IF d NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Période invalide. Choisissez 7, 30 ou 90 jours.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id, COALESCE(pro_until > now(), false)
    INTO sid, pro
  FROM public.shops
  WHERE owner_id = auth.uid()
  LIMIT 1;

  IF sid IS NULL THEN
    RAISE EXCEPTION 'Aucune boutique.'
      USING ERRCODE = '42501';
  END IF;

  IF d = 90 AND NOT COALESCE(pro, false) THEN
    RAISE EXCEPTION 'Les statistiques sur 90 jours sont réservées à VAlex Pro.'
      USING ERRCODE = '42501';
  END IF;

  WITH days AS (
    SELECT generate_series(current_date - (d - 1), current_date, interval '1 day')::date AS day
  ),
  v AS (
    SELECT pv.day, sum(pv.n) n
    FROM public.product_view_days pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE p.shop_id = sid AND pv.day > current_date - d
    GROUP BY 1
  ),
  o AS (
    SELECT created_at::date AS day,
           count(*) n,
           sum(total_cents) FILTER (WHERE status <> 'cancelled') cents
    FROM public.orders
    WHERE shop_id = sid AND created_at::date > current_date - d
    GROUP BY 1
  ),
  series AS (
    SELECT days.day,
           coalesce(v.n, 0) views,
           coalesce(o.n, 0) orders,
           coalesce(o.cents, 0) revenue
    FROM days
    LEFT JOIN v ON v.day = days.day
    LEFT JOIN o ON o.day = days.day
  ),
  top AS (
    SELECT p.id, p.title, p.views,
           coalesce((
             SELECT sum(oi.qty)
             FROM public.order_items oi
             JOIN public.orders oo ON oo.id = oi.order_id
             WHERE oi.product_id = p.id AND oo.status <> 'cancelled'
           ), 0) sold
    FROM public.products p
    WHERE p.shop_id = sid
    ORDER BY p.views DESC
    LIMIT CASE WHEN pro THEN 10 ELSE 3 END
  )
  SELECT jsonb_build_object(
    'pro', pro,
    'days', d,
    'series', (
      SELECT jsonb_agg(
        jsonb_build_object('d', day, 'v', views, 'o', orders, 'r', revenue)
        ORDER BY day
      )
      FROM series
    ),
    'prev', jsonb_build_object(
      'revenue', (
        SELECT coalesce(sum(total_cents) FILTER (WHERE status <> 'cancelled'), 0)
        FROM public.orders
        WHERE shop_id = sid
          AND created_at::date BETWEEN current_date - 2*d + 1 AND current_date - d
      ),
      'orders', (
        SELECT count(*)
        FROM public.orders
        WHERE shop_id = sid
          AND created_at::date BETWEEN current_date - 2*d + 1 AND current_date - d
      ),
      'views', (
        SELECT coalesce(sum(pv.n), 0)
        FROM public.product_view_days pv
        JOIN public.products p ON p.id = pv.product_id
        WHERE p.shop_id = sid
          AND pv.day BETWEEN current_date - 2*d + 1 AND current_date - d
      )
    ),
    'top', (SELECT coalesce(jsonb_agg(to_jsonb(top)), '[]'::jsonb) FROM top),
    'status', (
      SELECT coalesce(jsonb_object_agg(s, n), '{}'::jsonb)
      FROM (
        SELECT status::text s, count(*) n
        FROM public.orders
        WHERE shop_id = sid
        GROUP BY 1
      ) x
    ),
    'followers', (SELECT count(*) FROM public.follows WHERE shop_id = sid),
    'buyers', (
      SELECT count(DISTINCT buyer_id)
      FROM public.orders
      WHERE shop_id = sid AND status <> 'cancelled'
    ),
    'hours', CASE WHEN pro THEN (
      SELECT jsonb_agg(coalesce(h.n, 0) ORDER BY g)
      FROM generate_series(0, 23) g
      LEFT JOIN (
        SELECT extract(hour FROM created_at AT TIME ZONE 'America/Port-au-Prince')::int hr,
               count(*) n
        FROM public.orders
        WHERE shop_id = sid
        GROUP BY 1
      ) h ON h.hr = g
    ) END,
    'depts', CASE WHEN pro THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('k', k, 'n', n) ORDER BY n DESC), '[]'::jsonb)
      FROM (
        SELECT coalesce(ship_department, '?') k, count(*) n
        FROM public.orders
        WHERE shop_id = sid AND status <> 'cancelled'
        GROUP BY 1
      ) x
    ) END,
    'repeat', CASE WHEN pro THEN (
      SELECT count(*)
      FROM (
        SELECT buyer_id
        FROM public.orders
        WHERE shop_id = sid AND status <> 'cancelled'
        GROUP BY 1
        HAVING count(*) > 1
      ) x
    ) END,
    'wants', CASE WHEN pro THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('t', p.title, 'n', w.n) ORDER BY w.n DESC), '[]'::jsonb)
      FROM (
        SELECT product_id, count(*) n
        FROM public.product_wants
        GROUP BY 1
      ) w
      JOIN public.products p ON p.id = w.product_id
      WHERE p.shop_id = sid
    ) END
  )
  INTO res;

  RETURN res;
END
$function$;

REVOKE ALL ON FUNCTION public.shop_stats(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_stats(integer) TO authenticated, service_role;
