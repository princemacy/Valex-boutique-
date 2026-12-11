-- A deleted media row is not a legacy path: never expose it as a public catalog image.
CREATE OR REPLACE FUNCTION public.catalog_media_path_is_public(p_storage_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $catalog_media$
  SELECT NOT EXISTS (
    SELECT 1
      FROM public.media_assets m
     WHERE m.storage_path = p_storage_path
       AND NOT (m.bucket = 'product-images' AND m.status = 'approved' AND m.deleted_at IS NULL)
  );
$catalog_media$;

REVOKE ALL ON FUNCTION public.catalog_media_path_is_public(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catalog_media_path_is_public(text) TO anon, authenticated;
