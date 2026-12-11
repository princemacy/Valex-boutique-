-- Public product catalog must never advertise a private/quarantined storage object.
-- Expose only a boolean decision; anon must not receive SELECT on media_assets.
CREATE OR REPLACE FUNCTION public.catalog_media_path_is_public(p_storage_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.media_assets m
     WHERE m.storage_path = p_storage_path
       AND m.deleted_at IS NULL
       AND NOT (m.bucket = 'product-images' AND m.status = 'approved')
  );
$;

REVOKE ALL ON FUNCTION public.catalog_media_path_is_public(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catalog_media_path_is_public(text) TO anon, authenticated;

-- Legacy product_images without a media_assets row remain visible for backwards compatibility.
CREATE OR REPLACE VIEW public.catalog_products
WITH (security_invoker = true)
AS
SELECT
  p.id,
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
  (SELECT min(v.price_cents)
     FROM public.product_variants v
    WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
  (SELECT coalesce(sum(v.stock), 0::bigint)
     FROM public.product_variants v
    WHERE v.product_id = p.id) AS total_stock,
  (SELECT i.storage_path
     FROM public.product_images i
    WHERE i.product_id = p.id
      AND public.catalog_media_path_is_public(i.storage_path)
    ORDER BY i.is_primary DESC, i.position
    LIMIT 1) AS cover_path,
  (SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i.position)
     FROM public.product_images i
    WHERE i.product_id = p.id
      AND public.catalog_media_path_is_public(i.storage_path)) AS image_paths,
  s.name AS shop_name,
  s.slug AS shop_slug,
  s.logo_url AS shop_logo,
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
  (SELECT round(avg(rv.rating), 1)
     FROM public.reviews rv WHERE rv.product_id = p.id) AS rating_avg,
  (SELECT count(*) FROM public.reviews rv WHERE rv.product_id = p.id) AS rating_count,
  (SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric
                / nullif(count(*), 0)::numeric)
     FROM public.reviews rv WHERE rv.product_id = p.id) AS five_star_pct,
  (SELECT count(DISTINCT v.color)
     FROM public.product_variants v
    WHERE v.product_id = p.id AND v.color IS NOT NULL AND v.color <> '') AS colors_count,
  s.is_verified AS shop_verified,
  p.occasions,
  p.age_group,
  p.kid_gender,
  p.plus_size,
  (SELECT array_agg(x.hex)
     FROM (
       SELECT DISTINCT ON (coalesce(v.color_hex, v.color))
              coalesce(v.color_hex, '') AS hex, v.position
         FROM public.product_variants v
        WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
        ORDER BY coalesce(v.color_hex, v.color), v.position
     ) x) AS color_hexes,
  (SELECT max(v.price_cents)
     FROM public.product_variants v
    WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents
FROM public.products p
JOIN public.shops s ON s.id = p.shop_id
JOIN public.categories c ON c.id = p.category_id
LEFT JOIN public.categories r ON r.id = c.parent_id
WHERE p.status = 'published'::public.product_status
  AND s.is_active
  AND s.status = 'approved'::public.shop_status
  -- A published product whose only photos are private/pending is not public yet.
  AND (
    NOT EXISTS (SELECT 1 FROM public.product_images any_image WHERE any_image.product_id = p.id)
    OR EXISTS (
      SELECT 1
        FROM public.product_images visible_image
       WHERE visible_image.product_id = p.id
         AND NOT EXISTS (
           SELECT 1 FROM public.media_assets m
           WHERE m.storage_path = visible_image.storage_path
             AND m.deleted_at IS NULL
             AND NOT (m.bucket = 'product-images' AND m.status = 'approved')
         )
    )
  );

COMMENT ON VIEW public.catalog_products IS
  'Public catalog. Only approved public product images (or legacy paths without media_assets rows) are exposed.';
