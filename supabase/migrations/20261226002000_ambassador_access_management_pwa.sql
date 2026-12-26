-- Owner-only access management read model for approved Ambassador shop access.
-- The owner can change only permissions the Ambassador originally requested.
CREATE OR REPLACE FUNCTION public.influencer_seller_access_management_list(p_shop_id uuid)
RETURNS TABLE(
  access_id uuid,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  access_level text,
  permissions text[],
  requested_permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz,
  access_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous à VAlex.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops
    WHERE id = p_shop_id AND owner_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Seul le propriétaire peut consulter les accès de cette boutique.';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.influencer_id,
    COALESCE(
      NULLIF(TRIM(app.public_name), ''),
      CASE
        WHEN NULLIF(TRIM(amb.tiktok_handle), '') IS NOT NULL
          THEN 'Ambassadeur @' || TRIM(amb.tiktok_handle)
        ELSE 'Partenaire VAlex'
      END
    )::text,
    app.bio,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'platform', sa.platform,
        'handle', sa.handle,
        'profile_url', sa.profile_url,
        'follower_count', sa.follower_count,
        'verification_status', sa.verification_status
      ) ORDER BY sa.platform)
      FROM public.influencer_social_accounts sa
      WHERE sa.user_id = a.influencer_id
    ), '[]'::jsonb)
    ||
    CASE
      WHEN amb.user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.influencer_social_accounts sa
          WHERE sa.user_id = a.influencer_id AND sa.platform = 'tiktok'
        )
      THEN jsonb_build_array(jsonb_build_object(
        'platform', 'tiktok',
        'handle', amb.tiktok_handle,
        'profile_url', amb.profile_url,
        'follower_count', NULL,
        'verification_status', 'approved'
      ))
      ELSE '[]'::jsonb
    END,
    a.access_level,
    COALESCE(a.permissions, ARRAY[]::text[]),
    COALESCE(requested.requested_permissions, ARRAY[]::text[]),
    a.granted_at,
    attribution.commission_rate_bps,
    attribution.ends_at,
    a.status
  FROM public.influencer_shop_access a
  JOIN public.shops s
    ON s.id = a.shop_id
   AND s.owner_id = (SELECT auth.uid())
  LEFT JOIN public.influencer_applications app
    ON app.user_id = a.influencer_id
   AND app.status = 'verified'
  LEFT JOIN public.influencer_ambassador_applications amb
    ON amb.user_id = a.influencer_id
  LEFT JOIN public.influencer_shop_access_requests requested
    ON requested.id = a.access_request_id
  LEFT JOIN LATERAL (
    SELECT x.commission_rate_bps, x.ends_at
    FROM public.influencer_shop_attributions x
    WHERE x.shop_id = a.shop_id
      AND x.influencer_id = a.influencer_id
    ORDER BY x.starts_at DESC
    LIMIT 1
  ) attribution ON true
  WHERE a.shop_id = p_shop_id
  ORDER BY a.granted_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.influencer_seller_access_management_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.influencer_seller_access_management_list(uuid) TO authenticated;

COMMENT ON FUNCTION public.influencer_seller_access_management_list(uuid) IS
'Returns delegated Ambassador access for the authenticated shop owner, including the original requested permission ceiling. Never grants access.';
