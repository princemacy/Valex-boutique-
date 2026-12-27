-- Public TikTok-style profile summary. Keep profile tables private and never
-- include precise location or contact fields in this public response.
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
    'profile_type', CASE WHEN v_shop_is_public THEN 'shop' ELSE 'buyer' END,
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

COMMENT ON FUNCTION public.profile_summary(text) IS
  'Returns only public profile fields and creator social counters in one call; never returns location, phone, email, or private profile columns.';
