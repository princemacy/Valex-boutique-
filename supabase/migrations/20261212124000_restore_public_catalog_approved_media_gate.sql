-- Restore the public-catalog invariant lost when the view was recreated on 2026-12-12.
-- Keep this guard covered by the site regression suite: tests/site.test.mjs.
-- A published product with media references but no approved public image must not
-- leak into the public feed with a broken image placeholder.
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
    ( SELECT min(v.price_cents)
           FROM public.product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
    ( SELECT COALESCE(sum(v.stock), 0::bigint)
           FROM public.product_variants v
          WHERE v.product_id = p.id) AS total_stock,
    ( SELECT i.storage_path
           FROM public.product_images i
          WHERE i.product_id = p.id
            AND public.catalog_media_path_is_public(i.storage_path)
          ORDER BY i.is_primary DESC, i.position
         LIMIT 1) AS cover_path,
    ( SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i.position)
           FROM public.product_images i
          WHERE i.product_id = p.id
            AND public.catalog_media_path_is_public(i.storage_path)) AS image_paths,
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
    ( SELECT round(avg(rv.rating), 1)
           FROM public.reviews rv
          WHERE rv.product_id = p.id
            AND rv.moderation_status = 'published'::text) AS rating_avg,
    ( SELECT count(*)
           FROM public.reviews rv
          WHERE rv.product_id = p.id
            AND rv.moderation_status = 'published'::text) AS rating_count,
    ( SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric
                   / NULLIF(count(*), 0)::numeric)
           FROM public.reviews rv
          WHERE rv.product_id = p.id
            AND rv.moderation_status = 'published'::text) AS five_star_pct,
    ( SELECT count(DISTINCT v.color)
           FROM public.product_variants v
          WHERE v.product_id = p.id
            AND v.color IS NOT NULL
            AND v.color <> ''::text) AS colors_count,
    s.is_verified AS shop_verified,
    p.occasions,
    p.age_group,
    p.kid_gender,
    p.plus_size,
    ( SELECT array_agg(x.hex)
           FROM (
             SELECT DISTINCT ON (COALESCE(v.color_hex, v.color))
                    COALESCE(v.color_hex, ''::text) AS hex,
                    v.position
               FROM public.product_variants v
              WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
              ORDER BY COALESCE(v.color_hex, v.color), v.position
           ) x) AS color_hexes,
    ( SELECT max(v.price_cents)
           FROM public.product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
JOIN public.categories c ON c.id = p.category_id
LEFT JOIN public.categories r ON r.id = c.parent_id
WHERE p.status = 'published'::public.product_status
  AND s.is_active
  AND s.status = 'approved'::public.shop_status
  AND (
    NOT EXISTS (
      SELECT 1
        FROM public.product_images any_image
       WHERE any_image.product_id = p.id
    )
    OR EXISTS (
      SELECT 1
        FROM public.product_images visible_image
       WHERE visible_image.product_id = p.id
         AND public.catalog_media_path_is_public(visible_image.storage_path)
    )
  );

COMMENT ON VIEW public.catalog_products IS
  'Public catalog: product media must be approved and public; published products with only pending or quarantined images remain hidden until review.';
