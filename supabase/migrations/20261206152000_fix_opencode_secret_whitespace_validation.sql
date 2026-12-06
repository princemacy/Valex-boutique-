-- Use PostgreSQL's POSIX whitespace class; avoid backslash escape ambiguity.
CREATE OR REPLACE FUNCTION public.admin_ai_provider_secret_set(p_provider text, p_secret text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, vault, pg_temp
AS $$
DECLARE
  secret_id uuid;
  provider_name text := lower(trim(coalesce(p_provider, '')));
  secret_value text := trim(coalesce(p_secret, ''));
BEGIN
  IF provider_name <> 'opencode' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'provider_not_allowed');
  END IF;
  IF length(secret_value) < 24 OR length(secret_value) > 512 OR secret_value ~ '[[:space:]]' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_secret_format');
  END IF;
  SELECT id INTO secret_id FROM vault.decrypted_secrets WHERE name = provider_name LIMIT 1;
  IF secret_id IS NULL THEN
    PERFORM vault.create_secret(secret_value, provider_name, 'VAlex Intelligence provider credential (encrypted Vault)', NULL);
  ELSE
    PERFORM vault.update_secret(secret_id, secret_value, provider_name, 'VAlex Intelligence provider credential (encrypted Vault)', NULL);
  END IF;
  RETURN jsonb_build_object('ok', true, 'provider', provider_name, 'configured', true);
END;
$$;
