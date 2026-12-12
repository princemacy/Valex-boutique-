CREATE OR REPLACE FUNCTION public.catalog_media_path_is_public(p_storage_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.media_assets m
     WHERE m.storage_path = p_storage_path
       AND NOT (
         m.bucket IN ('product-images', 'shop-logos')
         AND m.status = 'approved'
         AND m.deleted_at IS NULL
       )
  );
$function$;

CREATE OR REPLACE VIEW public.catalog_products AS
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
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
    ( SELECT COALESCE(sum(v.stock), 0::bigint) AS "coalesce"
           FROM product_variants v
          WHERE v.product_id = p.id) AS total_stock,
    ( SELECT i.storage_path
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)
          ORDER BY i.is_primary DESC, i."position"
         LIMIT 1) AS cover_path,
    ( SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i."position") AS array_agg
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)) AS image_paths,
    s.name AS shop_name,
    s.slug AS shop_slug,
        CASE
            WHEN catalog_media_path_is_public(s.logo_url) THEN s.logo_url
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
    product_sold(p.id) AS sold_count,
    ( SELECT round(avg(rv.rating), 1) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id) AS rating_avg,
    ( SELECT count(*) AS count
           FROM reviews rv
          WHERE rv.product_id = p.id) AS rating_count,
    ( SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric / NULLIF(count(*), 0)::numeric) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id) AS five_star_pct,
    ( SELECT count(DISTINCT v.color) AS count
           FROM product_variants v
          WHERE v.product_id = p.id AND v.color IS NOT NULL AND v.color <> ''::text) AS colors_count,
    s.is_verified AS shop_verified,
    p.occasions,
    p.age_group,
    p.kid_gender,
    p.plus_size,
    ( SELECT array_agg(x.hex) AS array_agg
           FROM ( SELECT DISTINCT ON ((COALESCE(v.color_hex, v.color))) COALESCE(v.color_hex, ''::text) AS hex,
                    v."position"
                   FROM product_variants v
                  WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
                  ORDER BY (COALESCE(v.color_hex, v.color)), v."position") x) AS color_hexes,
    ( SELECT max(v.price_cents) AS max
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents
   FROM products p
     JOIN shops s ON s.id = p.shop_id
     JOIN categories c ON c.id = p.category_id
     LEFT JOIN categories r ON r.id = c.parent_id
  WHERE p.status = 'published'::product_status AND s.is_active AND s.status = 'approved'::shop_status;;
