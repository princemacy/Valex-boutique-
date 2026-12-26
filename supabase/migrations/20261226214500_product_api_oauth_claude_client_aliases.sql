-- Keep a single VAlex grant for Claude while recognizing still-consented
-- tokens issued to older dynamic client IDs with the exact official callback.

CREATE OR REPLACE FUNCTION public.valex_product_api_oauth_connection_activate(
  p_owner_id uuid,
  p_authorization_id text,
  p_key_hash text,
  p_allow_create boolean,
  p_allow_publish boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_auth auth.oauth_authorizations;
  v_client auth.oauth_clients;
  v_existing private.product_api_keys;
  v_owner_shop boolean := false;
  v_can_read_delegated boolean := false;
  v_can_create boolean := false;
  v_can_upload boolean := false;
  v_scopes text[] := ARRAY['products:read:public','mcp:products:read']::text[];
  v_created jsonb;
  v_label text;
  v_prefix text;
  v_oauth_scopes text[];
  v_row private.product_api_keys;
BEGIN
  IF p_owner_id IS NULL
    OR p_authorization_id IS NULL
    OR char_length(p_authorization_id) NOT BETWEEN 12 AND 256
    OR p_key_hash IS NULL
    OR p_key_hash !~ '^[a-f0-9]{64}$'
    OR p_allow_create IS NULL
    OR p_allow_publish IS NULL
    OR (p_allow_publish AND NOT p_allow_create)
  THEN
    RAISE EXCEPTION 'Paramètres de connexion OAuth invalides.' USING ERRCODE='22023';
  END IF;

  -- The authorization must have been approved by this exact VAlex user
  -- for this exact MCP resource. A pending or denied request never creates access.
  SELECT * INTO v_auth
  FROM auth.oauth_authorizations a
  WHERE a.authorization_id=p_authorization_id
    AND a.user_id=p_owner_id
    AND a.status='approved'
    AND a.response_type='code'
    AND a.resource='https://valexboutique.store/api/product/mcp'
    AND a.expires_at>now()
  FOR UPDATE;

  IF v_auth.id IS NULL THEN
    RAISE EXCEPTION 'Autorisation OAuth absente, expirée ou non approuvée.' USING ERRCODE='42501';
  END IF;

  -- The MCP resource exposes email as its only identity/data scope.
  -- offline_access is accepted only for OAuth token refresh; it grants no
  -- additional VAlex data. openid, profile, phone and unknown scopes are denied.
  IF v_auth.scope IS NULL OR btrim(v_auth.scope)='' THEN
    RAISE EXCEPTION 'Le client OAuth demande un scope d’identité non autorisé.' USING ERRCODE='42501';
  END IF;
  v_oauth_scopes := regexp_split_to_array(btrim(v_auth.scope), '\s+');
  IF NOT ('email'=ANY(v_oauth_scopes))
    OR NOT (v_oauth_scopes <@ ARRAY['email','offline_access']::text[])
  THEN
    RAISE EXCEPTION 'Le client OAuth demande un scope d’identité non autorisé.' USING ERRCODE='42501';
  END IF;

  -- Supabase DCR may register a public client or a confidential client.
  -- Supabase validates confidential client secrets at /oauth/token. VAlex
  -- never reads, copies or returns the secret; it only verifies client metadata
  -- and accepts the supported authentication methods.
  SELECT * INTO v_client
  FROM auth.oauth_clients c
  WHERE c.id=v_auth.client_id
    AND c.deleted_at IS NULL
    AND (
      (c.client_type='public' AND c.token_endpoint_auth_method='none')
      OR
      (c.client_type='confidential'
        AND c.token_endpoint_auth_method IN ('client_secret_post','client_secret_basic')
        AND c.client_secret_hash IS NOT NULL)
    );

  IF v_client.id IS NULL THEN
    RAISE EXCEPTION 'Client OAuth public inconnu ou non autorisé.' USING ERRCODE='42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=p_owner_id AND p.is_blocked=true
  ) THEN
    RAISE EXCEPTION 'Compte VAlex bloqué.' USING ERRCODE='42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.shops s
    WHERE s.owner_id=p_owner_id AND s.is_demo=false
  ) INTO v_owner_shop;

  SELECT EXISTS (
    SELECT 1
    FROM public.influencer_shop_access a
    JOIN public.shops s ON s.id=a.shop_id
    WHERE a.influencer_id=p_owner_id
      AND a.status='active'
      AND 'products.read'=ANY(a.permissions)
      AND s.is_demo=false
      AND private.influencer_program_user_is_approved(p_owner_id)
  ) OR EXISTS (
    SELECT 1
    FROM public.seller_partner_agreements a
    JOIN public.shops s ON s.id=a.shop_id AND s.owner_id=a.seller_id
    WHERE a.partner_id=p_owner_id
      AND a.status='active'
      AND a.accepted_terms=true
      AND a.starts_at<=now()
      AND a.ends_at>now()
      AND 'products.read'=ANY(a.permissions)
      AND s.is_demo=false
  ) INTO v_can_read_delegated;

  SELECT v_owner_shop OR EXISTS (
    SELECT 1
    FROM public.influencer_shop_access a
    JOIN public.shops s ON s.id=a.shop_id
    WHERE a.influencer_id=p_owner_id
      AND a.status='active'
      AND 'products.create'=ANY(a.permissions)
      AND s.is_demo=false
      AND private.influencer_program_user_is_approved(p_owner_id)
  ) OR EXISTS (
    SELECT 1
    FROM public.seller_partner_agreements a
    JOIN public.shops s ON s.id=a.shop_id AND s.owner_id=a.seller_id
    WHERE a.partner_id=p_owner_id
      AND a.status='active'
      AND a.accepted_terms=true
      AND a.starts_at<=now()
      AND a.ends_at>now()
      AND 'products.create'=ANY(a.permissions)
      AND s.is_demo=false
  ) INTO v_can_create;

  SELECT v_owner_shop OR EXISTS (
    SELECT 1
    FROM public.influencer_shop_access a
    JOIN public.shops s ON s.id=a.shop_id
    WHERE a.influencer_id=p_owner_id
      AND a.status='active'
      AND 'media.manage'=ANY(a.permissions)
      AND s.is_demo=false
      AND private.influencer_program_user_is_approved(p_owner_id)
  ) OR EXISTS (
    SELECT 1
    FROM public.seller_partner_agreements a
    JOIN public.shops s ON s.id=a.shop_id AND s.owner_id=a.seller_id
    WHERE a.partner_id=p_owner_id
      AND a.status='active'
      AND a.accepted_terms=true
      AND a.starts_at<=now()
      AND a.ends_at>now()
      AND 'media.manage'=ANY(a.permissions)
      AND s.is_demo=false
  ) INTO v_can_upload;

  IF NOT (v_owner_shop OR v_can_read_delegated OR v_can_create) THEN
    RAISE EXCEPTION 'Une boutique ou un droit partenaire actif est requis pour connecter un assistant.' USING ERRCODE='42501';
  END IF;

  IF v_owner_shop THEN
    v_scopes := array_append(v_scopes,'products:read:owned');
  END IF;
  IF v_can_read_delegated THEN
    v_scopes := array_append(v_scopes,'products:read:delegated');
  END IF;
  IF v_can_create AND p_allow_create THEN
    v_scopes := array_append(v_scopes,'products:create');
  END IF;
  IF v_can_create AND v_can_upload AND p_allow_create THEN
    v_scopes := array_append(v_scopes,'media:upload');
  END IF;
  -- Publishing is a separate, explicit consent and is restricted to owner accounts.
  IF p_allow_publish AND NOT v_owner_shop THEN
    RAISE EXCEPTION 'La publication OAuth est réservée au propriétaire de la boutique.' USING ERRCODE='42501';
  END IF;
  IF p_allow_publish AND v_owner_shop THEN
    v_scopes := array_append(v_scopes,'products:publish');
  END IF;

  IF v_client.client_name='Claude'
    AND v_client.registration_type='dynamic'
    AND v_client.client_type='confidential'
    AND v_client.token_endpoint_auth_method='client_secret_post'
    AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
  THEN
    -- Serialize reconnects for this one Claude app identity, regardless of DCR ID.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':oauth:claude',0));
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':' || v_client.id::text,0));
  END IF;

  v_label := left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64);
  v_prefix := 'oauth_' || left(replace(v_client.id::text,'-',''),8);

  -- Reuse an expired-but-not-revoked mapping. The partial unique index is
  -- intentionally based on revoked_at, so an expired mapping must be refreshed
  -- in place instead of inserting a second row for the same user/client pair.
  SELECT k.* INTO v_existing
  FROM private.product_api_keys k
  JOIN auth.oauth_clients mapped
    ON mapped.id=k.oauth_client_id
   AND mapped.deleted_at IS NULL
  JOIN auth.oauth_consents mapped_consent
    ON mapped_consent.client_id=mapped.id
   AND mapped_consent.user_id=k.owner_id
   AND mapped_consent.revoked_at IS NULL
   AND mapped_consent.scopes IS NOT NULL
   AND 'email'=ANY(regexp_split_to_array(btrim(mapped_consent.scopes),'[[:space:]]+'))
   AND regexp_split_to_array(btrim(mapped_consent.scopes),'[[:space:]]+') <@ ARRAY['email','offline_access']::text[]
  WHERE k.owner_id=p_owner_id
    AND k.auth_type='oauth'
    AND k.revoked_at IS NULL
    AND (
      k.oauth_client_id=v_client.id
      OR (
        v_client.client_name='Claude'
        AND v_client.registration_type='dynamic'
        AND v_client.client_type='confidential'
        AND v_client.token_endpoint_auth_method='client_secret_post'
        AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
        AND mapped.client_name='Claude'
        AND mapped.registration_type='dynamic'
        AND mapped.client_type='confidential'
        AND mapped.token_endpoint_auth_method='client_secret_post'
        AND mapped.client_secret_hash IS NOT NULL
        AND mapped.redirect_uris='https://claude.ai/api/mcp/auth_callback'
      )
    )
  ORDER BY (k.oauth_client_id=v_client.id) DESC,k.created_at DESC
  LIMIT 1
  FOR UPDATE OF k;

  IF v_existing.id IS NOT NULL THEN
    IF v_client.client_name='Claude'
      AND v_client.registration_type='dynamic'
      AND v_client.client_type='confidential'
      AND v_client.token_endpoint_auth_method='client_secret_post'
      AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
    THEN
      -- Keep a single revocable VAlex permission row for all approved DCR IDs
      -- that represent this exact Claude application identity.
      UPDATE private.product_api_keys duplicate
      SET revoked_at=now()
      FROM auth.oauth_clients duplicate_client
      WHERE duplicate.oauth_client_id=duplicate_client.id
        AND duplicate.owner_id=p_owner_id
        AND duplicate.auth_type='oauth'
        AND duplicate.revoked_at IS NULL
        AND duplicate.id<>v_existing.id
        AND duplicate_client.deleted_at IS NULL
        AND duplicate_client.client_name='Claude'
        AND duplicate_client.registration_type='dynamic'
        AND duplicate_client.client_type='confidential'
        AND duplicate_client.token_endpoint_auth_method='client_secret_post'
        AND duplicate_client.client_secret_hash IS NOT NULL
        AND duplicate_client.redirect_uris='https://claude.ai/api/mcp/auth_callback';
    END IF;

    UPDATE private.product_api_keys
    SET key_hash=p_key_hash,
        key_prefix=v_prefix,
        scopes=v_scopes,
        expires_at=NULL,
        oauth_client_id=v_client.id,
        oauth_client_name=left(coalesce(v_client.client_name,'Assistant IA'),120),
        label=v_label
    WHERE id=v_existing.id
    RETURNING * INTO v_row;
  ELSE
    v_created := public.valex_product_api_key_create(
      p_owner_id,
      v_label,
      v_prefix,
      p_key_hash,
      v_scopes,
      NULL
    );

    UPDATE private.product_api_keys
    SET auth_type='oauth',
        oauth_client_id=v_client.id,
        oauth_client_name=left(coalesce(v_client.client_name,'Assistant IA'),120)
    WHERE id=(v_created->>'id')::uuid
    RETURNING * INTO v_row;
  END IF;

  RETURN jsonb_build_object(
    'id',v_row.id,
    'owner_id',v_row.owner_id,
    'label',v_row.label,
    'auth_type',v_row.auth_type,
    'oauth_client_name',v_row.oauth_client_name,
    'scopes',v_row.scopes,
    'rate_limit_per_minute',v_row.rate_limit_per_minute,
    'created_at',v_row.created_at,
    'expires_at',v_row.expires_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean) TO service_role;

-- Resolve Claude access tokens against the one active VAlex grant for the same app.
-- Claude can retain a token for an older DCR client ID after reconnecting. The
-- requested client must still have its own active Supabase consent, and it must
-- match the exact Claude DCR fingerprint. The permission mapping itself remains
-- a single row, so VAlex revocation and the five-key limit remain authoritative.

CREATE OR REPLACE FUNCTION public.valex_product_api_oauth_key_lookup(
  p_owner_id uuid,
  p_client_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private, auth
AS $function$
  SELECT jsonb_build_object(
    'id',k.id,
    'owner_id',k.owner_id,
    'scopes',k.scopes,
    'rate_limit_per_minute',k.rate_limit_per_minute,
    'auth_type',k.auth_type,
    'oauth_client_id',k.oauth_client_id,
    'oauth_client_name',k.oauth_client_name
  )
  FROM auth.oauth_clients requested
  JOIN auth.oauth_consents requested_consent
    ON requested_consent.client_id=requested.id
   AND requested_consent.user_id=p_owner_id
   AND requested_consent.revoked_at IS NULL
   AND requested_consent.scopes IS NOT NULL
   AND 'email'=ANY(regexp_split_to_array(btrim(requested_consent.scopes),'[[:space:]]+'))
   AND regexp_split_to_array(btrim(requested_consent.scopes),'[[:space:]]+') <@ ARRAY['email','offline_access']::text[]
  JOIN private.product_api_keys k
    ON k.owner_id=p_owner_id
   AND k.auth_type='oauth'
   AND k.revoked_at IS NULL
   AND (k.expires_at IS NULL OR k.expires_at>now())
  JOIN auth.oauth_clients mapped
    ON mapped.id=k.oauth_client_id
   AND mapped.deleted_at IS NULL
  JOIN auth.oauth_consents mapped_consent
    ON mapped_consent.client_id=mapped.id
   AND mapped_consent.user_id=k.owner_id
   AND mapped_consent.revoked_at IS NULL
   AND mapped_consent.scopes IS NOT NULL
   AND 'email'=ANY(regexp_split_to_array(btrim(mapped_consent.scopes),'[[:space:]]+'))
   AND regexp_split_to_array(btrim(mapped_consent.scopes),'[[:space:]]+') <@ ARRAY['email','offline_access']::text[]
  WHERE requested.id=p_client_id
    AND requested.deleted_at IS NULL
    AND requested.client_name='Claude'
    AND requested.registration_type='dynamic'
    AND requested.client_type='confidential'
    AND requested.token_endpoint_auth_method='client_secret_post'
    AND requested.client_secret_hash IS NOT NULL
    AND requested.redirect_uris='https://claude.ai/api/mcp/auth_callback'
    AND mapped.client_name=requested.client_name
    AND mapped.registration_type=requested.registration_type
    AND mapped.client_type=requested.client_type
    AND mapped.token_endpoint_auth_method=requested.token_endpoint_auth_method
    AND mapped.client_secret_hash IS NOT NULL
    AND mapped.redirect_uris=requested.redirect_uris
  ORDER BY k.created_at DESC
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) TO service_role;
