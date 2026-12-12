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
      WHEN sh.id IS NULL OR NOT (sh.is_active AND sh.status::text = 'approved')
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
$function$
;
COMMENT ON FUNCTION public.public_profile(text) IS
  'Public profile reveals shop metadata only for active approved shops; private shop presence does not suppress public following count.';
