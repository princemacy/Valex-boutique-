-- Social identity belongs to the person. A shop is an owned publication/sales space.
-- Preserve old store follows by migrating them to the corresponding owner profile.
INSERT INTO public.video_creator_follows (follower_id, creator_id)
SELECT DISTINCT f.user_id, s.owner_id
FROM public.follows f
JOIN public.shops s ON s.id = f.shop_id
WHERE f.user_id IS NOT NULL
  AND s.owner_id IS NOT NULL
  AND f.user_id <> s.owner_id
ON CONFLICT (follower_id, creator_id) DO NOTHING;

-- Retain the legacy store-follow relation for backwards compatibility, but
-- do not block a person merely because they own a shop.
DROP POLICY IF EXISTS follows_insert_buyer_only ON public.follows;
CREATE POLICY follows_insert_buyer_only
ON public.follows
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.shops followed_shop
    WHERE followed_shop.id = shop_id
      AND followed_shop.is_active
      AND followed_shop.status::text = 'approved'
  )
);

-- One bounded query for the personal profiles followed by the current user.
CREATE OR REPLACE FUNCTION public.followed_profiles()
RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
  SELECT
    p.id,
    p.username,
    COALESCE(
      NULLIF(trim(concat_ws(' ', NULLIF(p.first_name, ''), NULLIF(p.last_name, ''))), ''),
      p.username,
      'Membre VAlex'
    ) AS display_name,
    p.avatar_url
  FROM public.video_creator_follows f
  JOIN public.profiles p ON p.id = f.creator_id
  WHERE f.follower_id = auth.uid()
    AND NOT COALESCE(p.is_blocked, false)
  ORDER BY f.created_at DESC
  LIMIT 100
$function$;

REVOKE ALL ON FUNCTION public.followed_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.followed_profiles() TO authenticated;

-- Add the shop owner's profile ID to the public catalogue projection.
-- It is appended to preserve the order and meaning of all existing columns.
CREATE OR REPLACE VIEW public.catalog_products
WITH (security_invoker = true)
AS
SELECT p.id,
    p.title,
    p.description,
    p.condition,
    p.base_price_cents,
    p.compare_at_cents,
    p.published_at,
    p.created_at,
    p.is_demo,
    p.video_path,
    p.views,
    p.shop_id,
    ( SELECT min(v.price_cents) AS min
           FROM public.product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
    ( SELECT COALESCE(sum(v.stock), 0::bigint) AS "coalesce"
           FROM public.product_variants v
          WHERE v.product_id = p.id) AS total_stock,
    ( SELECT i.storage_path
           FROM public.product_images i
          WHERE i.product_id = p.id AND public.catalog_media_path_is_public(i.storage_path)
          ORDER BY i.is_primary DESC, i."position"
         LIMIT 1) AS cover_path,
    ( SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i."position") AS array_agg
           FROM public.product_images i
          WHERE i.product_id = p.id AND public.catalog_media_path_is_public(i.storage_path)) AS image_paths,
    s.name AS shop_name,
    s.slug AS shop_slug,
    CASE
      WHEN public.catalog_media_path_is_public(s.logo_url) THEN s.logo_url
      ELSE NULL::text
    END AS shop_logo,
    s.city AS shop_city,
    s.department AS shop_department,
    s.whatsapp AS shop_whatsapp,
    s.phone AS shop_phone,
    s.is_founder AS shop_founder,
    c.slug AS category_slug,
    c.label AS category_label,
    r.slug AS rayon_slug,
    r.label AS rayon_label,
    p.audience,
    s.created_at AS shop_since,
    public.product_sold(p.id) AS sold_count,
    ( SELECT round(avg(rv.rating), 1) AS round
           FROM public.reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_avg,
    ( SELECT count(*) AS count
           FROM public.reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_count,
    ( SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric / NULLIF(count(*), 0)::numeric) AS round
           FROM public.reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS five_star_pct,
    ( SELECT count(DISTINCT v.color) AS count
           FROM public.product_variants v
          WHERE v.product_id = p.id AND v.color IS NOT NULL AND v.color <> ''::text) AS colors_count,
    s.is_verified AS shop_verified,
    p.occasions,
    p.age_group,
    p.kid_gender,
    p.plus_size,
    ( SELECT array_agg(x.hex) AS array_agg
           FROM (
             SELECT DISTINCT ON ((COALESCE(v.color_hex, v.color)))
               COALESCE(v.color_hex, ''::text) AS hex,
               v."position"
             FROM public.product_variants v
             WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
             ORDER BY (COALESCE(v.color_hex, v.color)), v."position"
           ) x
    ) AS color_hexes,
    ( SELECT max(v.price_cents) AS max
           FROM public.product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents,
    p.piece_mode,
    p.included_pieces,
    p.delivery_scope,
    p.delivery_departments,
    p.minimum_order_quantity,
    s.owner_id AS shop_owner_id
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
JOIN public.categories c ON c.id = p.category_id
LEFT JOIN public.categories r ON r.id = c.parent_id
WHERE p.status = 'published'::public.product_status
  AND s.is_active
  AND s.status = 'approved'::public.shop_status;

ALTER VIEW public.catalog_products SET (security_invoker = true);

COMMENT ON FUNCTION public.followed_profiles() IS
  'Returns the current user personal profiles followed; a shop is not a social account.';

-- Keep every legacy surface aligned with the same personal social identity.

CREATE OR REPLACE FUNCTION public.follower_count(s uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_owner uuid;
BEGIN
  PERFORM private.take_limit('follower_count', 300, interval '10 minutes');
  IF s IS NULL OR (
    NOT public.shop_is_public(s)
    AND NOT public.owns_shop(s)
    AND NOT public.is_admin()
  ) THEN
    RETURN 0;
  END IF;

  SELECT owner_id INTO v_owner FROM public.shops WHERE id = s;
  IF v_owner IS NULL THEN RETURN 0; END IF;
  RETURN (
    SELECT count(*) FROM public.video_creator_follows f
    WHERE f.creator_id = v_owner
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.public_profile(p_username text)
RETURNS TABLE (
  username text,
  display_name text,
  avatar_url text,
  profile_type text,
  follower_count bigint,
  following_count bigint,
  has_shop boolean,
  shop_name text,
  shop_slug text
)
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
    'person'::text,
    (SELECT count(*) FROM public.video_creator_follows f WHERE f.creator_id = p.id),
    (SELECT count(*) FROM public.video_creator_follows f WHERE f.follower_id = p.id),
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
    AND NOT COALESCE(p.is_blocked, false)
  LIMIT 1;
END
$function$;

REVOKE ALL ON FUNCTION public.public_profile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_profile(text) TO anon, authenticated;


CREATE OR REPLACE FUNCTION public.profile_summary(p_identifier text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_profile record;
  v_shop_id uuid;
  v_shop_name text;
  v_shop_slug text;
  v_shop_is_active boolean;
  v_shop_status text;
  v_shop_is_demo boolean;
  v_shop_is_public boolean := false;
  v_viewer_id uuid := auth.uid();
BEGIN
  PERFORM private.take_limit('profile_summary', 300, interval '10 minutes');

  IF p_identifier IS NULL OR length(trim(p_identifier)) < 3 OR length(trim(p_identifier)) > 80 THEN
    RETURN NULL;
  END IF;

  IF trim(p_identifier) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT p.id, p.username, p.first_name, p.last_name, p.avatar_url, p.is_verified
      INTO v_profile
    FROM public.profiles p
    WHERE p.id = trim(p_identifier)::uuid
      AND NOT COALESCE(p.is_blocked, false);
  ELSE
    IF length(trim(p_identifier)) > 24 THEN
      RETURN NULL;
    END IF;
    SELECT p.id, p.username, p.first_name, p.last_name, p.avatar_url, p.is_verified
      INTO v_profile
    FROM public.profiles p
    WHERE lower(p.username) = lower(trim(p_identifier))
      AND NOT COALESCE(p.is_blocked, false);
  END IF;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT s.id, s.name, s.slug, s.is_active, s.status::text, s.is_demo
    INTO v_shop_id, v_shop_name, v_shop_slug, v_shop_is_active, v_shop_status, v_shop_is_demo
  FROM public.shops s
  WHERE s.owner_id = v_profile.id
  ORDER BY s.created_at DESC
  LIMIT 1;

  v_shop_is_public :=
    v_shop_id IS NOT NULL
    AND COALESCE(v_shop_is_active, false)
    AND COALESCE(v_shop_status = 'approved', false)
    AND NOT COALESCE(v_shop_is_demo, false);

  RETURN jsonb_build_object(
    'id', v_profile.id,
    'username', v_profile.username,
    'display_name', COALESCE(
      NULLIF(trim(concat_ws(' ', NULLIF(v_profile.first_name, ''), NULLIF(v_profile.last_name, ''))), ''),
      v_profile.username,
      'Membre VAlex'
    ),
    'avatar_url', v_profile.avatar_url,
    'is_verified', COALESCE(v_profile.is_verified, false),
    'profile_type', 'person',
    'follower_count', (
      SELECT count(*) FROM public.video_creator_follows f WHERE f.creator_id = v_profile.id
    ),
    'following_count', (
      SELECT count(*) FROM public.video_creator_follows f WHERE f.follower_id = v_profile.id
    ),
    'total_likes', (
      SELECT count(*)
      FROM public.video_post_likes l
      JOIN public.video_posts vp ON vp.id = l.post_id
      WHERE vp.user_id = v_profile.id
        AND vp.moderation_status = 'published'
    ),
    'is_following', (
      v_viewer_id IS NOT NULL
      AND v_viewer_id <> v_profile.id
      AND EXISTS (
        SELECT 1 FROM public.video_creator_follows f
        WHERE f.follower_id = v_viewer_id AND f.creator_id = v_profile.id
      )
    ),
    'has_shop', v_shop_is_public,
    'shop_id', CASE WHEN v_shop_is_public THEN v_shop_id END,
    'shop_name', CASE WHEN v_shop_is_public THEN v_shop_name END,
    'shop_slug', CASE WHEN v_shop_is_public THEN v_shop_slug END
  );
END
$function$;
REVOKE ALL ON FUNCTION public.profile_summary(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profile_summary(text) TO anon, authenticated;

create or replace function private.notify_marketplace_product_published()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_shop_name text;
  v_product_url text;
begin
  if new.status::text <> 'published' or new.is_demo then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status::text is not distinct from new.status::text then
    return new;
  end if;

  select s.owner_id, s.name
    into v_seller, v_shop_name
  from public.shops s
  where s.id = new.shop_id
    and s.is_demo = false
    and s.is_active = true
    and s.status::text = 'approved';

  if not found or v_seller is null then
    return new;
  end if;

  v_product_url := '/#/produit/' || new.id::text;

  if not exists (
    select 1
    from public.products p
    join public.shops sh on sh.id = p.shop_id
    where sh.owner_id = v_seller
      and p.id <> new.id
      and p.status::text = 'published'
      and p.is_demo = false
      and sh.is_demo = false
  ) then
    perform public.notify_user(
      v_seller,
      'product_first_published',
      'Félicitations pour votre première publication !',
      'Votre premier produit est maintenant publié sur VAlex Boutique. Votre boutique prend vie : pensez à soigner vos photos, votre description et votre stock.',
      'marketplace:first-published-product:' || v_seller::text,
      jsonb_build_object(
        'url', '/#/produits',
        'product_id', new.id,
        'product_title', new.title
      )
    );
  end if;

  insert into public.notifications (
    user_id, kind, title, body, data, dedupe_key
  )
  select
    f.follower_id,
    'product_new',
    left('Nouveau produit chez ' || coalesce(v_shop_name, 'une boutique suivie'), 120),
    left(
      coalesce(v_shop_name, 'Une boutique que vous suivez') ||
      ' vient de publier « ' || new.title || ' ». Découvrez ce nouvel article sur VAlex Boutique.',
      500
    ),
    jsonb_build_object(
      'url', v_product_url,
      'product_id', new.id,
      'shop_id', new.shop_id
    ),
    'marketplace:new-product:' || new.id::text || ':' || f.follower_id::text
  from public.video_creator_follows f
  join public.profiles pr on pr.id = f.follower_id
  where f.creator_id = v_seller
    and f.follower_id <> v_seller
    and pr.is_blocked = false
  on conflict (dedupe_key) do nothing;

  return new;
end;
$$;

create or replace function private.notify_marketplace_completed_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_shop_id uuid;
  v_order_number text;
  v_item record;
  v_product_title text;
  v_category_id uuid;
  v_published_at timestamptz;
  v_total_units bigint;
  v_current_units bigint;
  v_previous_units bigint;
  v_unit_threshold integer;
  v_previous_buyers integer;
  v_current_buyers integer;
  v_buyer_threshold integer;
  v_recipient uuid;
begin
  if new.status <> 'confirmed_received' then
    return new;
  end if;

  select s.owner_id, s.id, o.number
    into v_seller, v_shop_id, v_order_number
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.id = new.order_id
    and s.is_demo = false
    and o.payment_status = 'received'
    and o.status::text <> 'cancelled';

  if not found or v_seller is null then
    return new;
  end if;

  -- ONE-TIME MILESTONE: first confirmed sale, protected by a permanent dedupe key.
  if not exists (
    select 1
    from public.order_events e
    join public.orders o on o.id = e.order_id
    join public.shops s on s.id = o.shop_id
    where s.owner_id = v_seller
      and s.is_demo = false
      and e.status = 'confirmed_received'
      and e.id <> new.id
  ) then
    perform public.notify_user(
      v_seller,
      'order_first_sale',
      'Votre première vente est confirmée !',
      'Félicitations ! Votre première vente sur VAlex Boutique est maintenant confirmée après réception par le client. Continuez à développer votre boutique.',
      'marketplace:first-confirmed-sale:' || v_seller::text,
      jsonb_build_object(
        'url', '/#/commandes',
        'order_id', new.order_id,
        'order_number', v_order_number
      )
    );
  end if;

  for v_item in
    select oi.product_id, sum(oi.qty)::bigint as current_units
    from public.order_items oi
    where oi.order_id = new.order_id
      and oi.product_id is not null
    group by oi.product_id
  loop
    -- Seller sales milestones count only delivered/received units.
    select coalesce(sum(oi.qty), 0)::bigint
      into v_total_units
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = o.shop_id
    where oi.product_id = v_item.product_id
      and s.owner_id = v_seller
      and s.is_demo = false
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and exists (
        select 1 from public.order_events e
        where e.order_id = o.id
          and e.status = 'confirmed_received'
      );

    v_current_units := v_item.current_units;
    v_previous_units := greatest(v_total_units - v_current_units, 0);

    -- A first order can cross 5/10/25/50 units too; do not suppress that milestone.
    select max(m.threshold)
      into v_unit_threshold
    from unnest(array[5, 10, 25, 50]::integer[]) as m(threshold)
    where v_previous_units < m.threshold
      and v_total_units >= m.threshold;

    if v_unit_threshold is not null then
      perform public.notify_user(
        v_seller,
        'product_popular',
        'Votre produit attire de plus en plus d’acheteurs !',
        '« ' || coalesce((
          select p.title from public.products p where p.id = v_item.product_id
        ), 'Votre produit') || ' » vient de franchir le cap de ' ||
          v_unit_threshold::text || ' unités achetées et réceptionnées. Bravo !',
        'marketplace:product-popular:' || v_item.product_id::text || ':' || v_unit_threshold::text,
        jsonb_build_object(
          'url', '/#/produit/' || v_item.product_id::text,
          'product_id', v_item.product_id,
          'milestone_units', v_unit_threshold
        )
      );
    end if;

    -- REPEATABLE CUSTOMER ALERT: the recently published product is genuinely trending.
    -- We count distinct buyers (not quantities or clicks), with confirmed receipt in 7 days.
    select p.title, p.category_id, coalesce(p.published_at, p.created_at)
      into v_product_title, v_category_id, v_published_at
    from public.products p
    where p.id = v_item.product_id
      and p.status::text = 'published'
      and p.is_demo = false;

    if not found or v_published_at < now() - interval '30 days' then
      continue;
    end if;

    select
      count(distinct o.buyer_id) filter (where e.id <> new.id)::integer,
      count(distinct o.buyer_id)::integer
      into v_previous_buyers, v_current_buyers
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = o.shop_id
    join public.order_events e on e.order_id = o.id
    where oi.product_id = v_item.product_id
      and s.is_demo = false
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and o.buyer_id is not null
      and e.status = 'confirmed_received'
      and e.created_at >= now() - interval '7 days';

    select max(m.threshold)
      into v_buyer_threshold
    from unnest(array[5, 10, 25, 50]::integer[]) as m(threshold)
    where coalesce(v_previous_buyers, 0) < m.threshold
      and coalesce(v_current_buyers, 0) >= m.threshold;

    if v_buyer_threshold is not null then
      -- Interested customers are people who favorited the same category recently
      -- or follow the product's shop. Buyers who already received this product are excluded.
      -- One trending email per recipient per 7 days prevents repeated blasts.
      for v_recipient in
        select distinct interested.user_id
        from (
          select f.user_id
          from public.favorites f
          join public.products liked on liked.id = f.product_id
          where liked.category_id = v_category_id
            and f.created_at >= now() - interval '180 days'

          union

          select fo.follower_id as user_id
          from public.video_creator_follows fo
          where fo.creator_id = v_seller
        ) interested
        join public.profiles pr on pr.id = interested.user_id
        where pr.is_blocked = false
          and interested.user_id <> v_seller
          and not exists (
            select 1
            from public.order_items bought
            join public.orders bo on bo.id = bought.order_id
            join public.order_events be on be.order_id = bo.id
            where bought.product_id = v_item.product_id
              and bo.buyer_id = interested.user_id
              and bo.payment_status = 'received'
              and bo.status::text <> 'cancelled'
              and be.status = 'confirmed_received'
          )
          and not exists (
            select 1
            from public.notifications recent
            where recent.user_id = interested.user_id
              and recent.kind = 'product_trending'
              and recent.created_at >= now() - interval '7 days'
          )
      loop
        perform public.notify_user(
          v_recipient,
          'product_trending',
          'Ce produit fait sensation sur VAlex !',
          'En 7 jours, ' || coalesce(v_current_buyers, 0)::text ||
            ' acheteurs différents ont commandé et réceptionné « ' ||
            v_product_title || ' ». Ce produit pourrait vous plaire : vous avez montré un intérêt pour cette catégorie.',
          'marketplace:product-trending:' || v_item.product_id::text || ':' ||
            v_buyer_threshold::text || ':' || v_recipient::text,
          jsonb_build_object(
            'url', '/#/produit/' || v_item.product_id::text,
            'product_id', v_item.product_id,
            'buyer_count_7d', v_current_buyers,
            'milestone_buyers', v_buyer_threshold
          )
        );
      end loop;
    end if;
  end loop;

  return new;
end;
$$;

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
    'followers', (SELECT count(*) FROM public.video_creator_follows WHERE creator_id = (SELECT owner_id FROM public.shops WHERE id = sid)),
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

