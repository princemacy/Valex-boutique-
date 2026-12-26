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
