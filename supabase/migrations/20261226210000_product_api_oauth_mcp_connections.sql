-- Per-user OAuth 2.1 connections for VAlex remote MCP.
-- Supabase Auth owns OAuth code/PKCE/token issuance. This migration binds an
-- approved OAuth authorization to the existing scoped Product API permission
-- record so all current product/shop RPCs keep enforcing the same rules.

ALTER TABLE private.product_api_keys
  ADD COLUMN IF NOT EXISTS auth_type text NOT NULL DEFAULT 'api_key',
  ADD COLUMN IF NOT EXISTS oauth_client_id uuid,
  ADD COLUMN IF NOT EXISTS oauth_client_name text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='private.product_api_keys'::regclass
      AND conname='product_api_keys_auth_type_check'
  ) THEN
    ALTER TABLE private.product_api_keys
      ADD CONSTRAINT product_api_keys_auth_type_check
      CHECK (auth_type IN ('api_key','oauth'));
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS product_api_keys_oauth_client_active_uidx
  ON private.product_api_keys(owner_id,oauth_client_id)
  WHERE auth_type='oauth' AND oauth_client_id IS NOT NULL AND revoked_at IS NULL;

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
  v_row private.product_api_keys;
BEGIN
  IF p_owner_id IS NULL
    OR p_authorization_id IS NULL
    OR char_length(p_authorization_id) NOT BETWEEN 12 AND 256
    OR p_key_hash IS NULL
    OR p_key_hash !~ '^[a-f0-9]{64}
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

  SELECT * INTO v_client
  FROM auth.oauth_clients c
  WHERE c.id=v_auth.client_id
    AND c.deleted_at IS NULL
    AND c.client_type='public'
    AND c.token_endpoint_auth_method='none';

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
      AND a.permissions && ARRAY['products.read','products.create','products.update','products.delete','media.manage']::text[]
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
      AND a.permissions && ARRAY['products.read','products.create','products.update','products.delete','media.manage']::text[]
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

  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':' || v_client.id::text,0));

  SELECT * INTO v_existing
  FROM private.product_api_keys k
  WHERE k.owner_id=p_owner_id
    AND k.auth_type='oauth'
    AND k.oauth_client_id=v_client.id
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
  ORDER BY k.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    UPDATE private.product_api_keys
    SET scopes=v_scopes,
        oauth_client_name=left(coalesce(v_client.client_name,'Assistant IA'),120),
        label=left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64)
    WHERE id=v_existing.id
    RETURNING * INTO v_row;
  ELSE
    v_label := left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64);
    v_prefix := 'oauth_' || left(replace(v_client.id::text,'-',''),8);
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
  FROM private.product_api_keys k
  JOIN auth.oauth_clients c
    ON c.id=k.oauth_client_id AND c.deleted_at IS NULL
  JOIN auth.oauth_consents consent
    ON consent.client_id=c.id
   AND consent.user_id=k.owner_id
   AND consent.revoked_at IS NULL
  WHERE k.owner_id=p_owner_id
    AND k.oauth_client_id=p_client_id
    AND k.auth_type='oauth'
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
  ORDER BY k.created_at DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.valex_product_api_key_list(p_owner_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',k.id,
    'label',k.label,
    'key_prefix',k.key_prefix,
    'auth_type',k.auth_type,
    'oauth_client_name',k.oauth_client_name,
    'scopes',k.scopes,
    'rate_limit_per_minute',k.rate_limit_per_minute,
    'created_at',k.created_at,
    'expires_at',k.expires_at,
    'revoked_at',k.revoked_at,
    'last_used_at',k.last_used_at
  ) ORDER BY k.created_at DESC),'[]'::jsonb)
  FROM private.product_api_keys k
  WHERE k.owner_id=p_owner_id;
$function$;

REVOKE ALL ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.valex_product_api_key_list(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_key_list(uuid) TO service_role;

    OR p_allow_create IS NULL
    OR p_allow_publish IS NULL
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

  SELECT * INTO v_client
  FROM auth.oauth_clients c
  WHERE c.id=v_auth.client_id
    AND c.deleted_at IS NULL
    AND c.client_type='public'
    AND c.token_endpoint_auth_method='none';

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
      AND a.permissions && ARRAY['products.read','products.create','products.update','products.delete','media.manage']::text[]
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
      AND a.permissions && ARRAY['products.read','products.create','products.update','products.delete','media.manage']::text[]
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
  IF v_can_create THEN
    v_scopes := array_append(v_scopes,'products:create');
  END IF;
  IF v_can_create AND v_can_upload THEN
    v_scopes := array_append(v_scopes,'media:upload');
  END IF;
  -- Publishing remains owner-only. Partners and ambassadors only get drafts.
  IF v_owner_shop THEN
    v_scopes := array_append(v_scopes,'products:publish');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':' || v_client.id::text,0));

  SELECT * INTO v_existing
  FROM private.product_api_keys k
  WHERE k.owner_id=p_owner_id
    AND k.auth_type='oauth'
    AND k.oauth_client_id=v_client.id
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
  ORDER BY k.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    UPDATE private.product_api_keys
    SET scopes=v_scopes,
        oauth_client_name=left(coalesce(v_client.client_name,'Assistant IA'),120),
        label=left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64)
    WHERE id=v_existing.id
    RETURNING * INTO v_row;
  ELSE
    v_label := left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64);
    v_prefix := 'oauth_' || left(replace(v_client.id::text,'-',''),8);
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
  FROM private.product_api_keys k
  JOIN auth.oauth_clients c
    ON c.id=k.oauth_client_id AND c.deleted_at IS NULL
  JOIN auth.oauth_consents consent
    ON consent.client_id=c.id
   AND consent.user_id=k.owner_id
   AND consent.revoked_at IS NULL
  WHERE k.owner_id=p_owner_id
    AND k.oauth_client_id=p_client_id
    AND k.auth_type='oauth'
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
  ORDER BY k.created_at DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.valex_product_api_key_list(p_owner_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, private
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',k.id,
    'label',k.label,
    'key_prefix',k.key_prefix,
    'auth_type',k.auth_type,
    'oauth_client_name',k.oauth_client_name,
    'scopes',k.scopes,
    'rate_limit_per_minute',k.rate_limit_per_minute,
    'created_at',k.created_at,
    'expires_at',k.expires_at,
    'revoked_at',k.revoked_at,
    'last_used_at',k.last_used_at
  ) ORDER BY k.created_at DESC),'[]'::jsonb)
  FROM private.product_api_keys k
  WHERE k.owner_id=p_owner_id;
$function$;

REVOKE ALL ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_key_lookup(uuid,uuid) TO service_role;

REVOKE ALL ON FUNCTION public.valex_product_api_key_list(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_key_list(uuid) TO service_role;
