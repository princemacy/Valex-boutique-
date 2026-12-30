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
