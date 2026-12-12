-- Preserve the already-correct extension validation and extend it to private and approved video buckets.
CREATE OR REPLACE FUNCTION public.storage_path_allowed(p_bucket text, p_path text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO pg_catalog
AS $function$
  SELECT CASE
    WHEN p_path IS NULL OR length(btrim(p_path)) < 3 THEN false
    WHEN p_path ~ '^/' THEN false
    WHEN p_path ~ '(^|/)\.\.(/|$)' THEN false
    WHEN position(chr(92) IN p_path) > 0 THEN false
    WHEN p_path ~* '\.(exe|sh|bat|cmd|js|mjs|html?|php|py|rb|svg)(\?|$)' THEN false
    WHEN p_bucket IN ('product-images','shop-logos','media-staging','relay-photos')
      THEN p_path ~* '\.(jpe?g|png|webp|avif)$'
    WHEN p_bucket IN ('product-videos','video-staging','product-videos-public')
      THEN p_path ~* '\.(mp4|webm|mov)$'
    WHEN p_bucket IN ('id-docs','courier-docs')
      THEN p_path ~* '\.(jpe?g|png|webp|pdf)$'
    ELSE false
  END;
$function$;

DO $$
BEGIN
  IF NOT public.storage_path_allowed('video-staging','123e4567-e89b-12d3-a456-426614174000/test.mp4') THEN
    RAISE EXCEPTION 'video-staging must accept valid MP4 paths';
  END IF;
  IF public.storage_path_allowed('video-staging','123e4567-e89b-12d3-a456-426614174000/test.exe') THEN
    RAISE EXCEPTION 'video-staging must reject executable paths';
  END IF;
END $$;
