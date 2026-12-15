-- Correct the extension allow-list used by quota-backed media uploads.
-- The previous function double-escaped the dot in its POSIX regular expressions,
-- so valid .jpg/.png paths were rejected before Storage upload began.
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
    WHEN p_bucket = 'product-videos' THEN p_path ~* '\.(mp4|webm|mov)$'
    WHEN p_bucket IN ('id-docs','courier-docs') THEN p_path ~* '\.(jpe?g|png|webp|pdf)$'
    ELSE false
  END;
$function$;
