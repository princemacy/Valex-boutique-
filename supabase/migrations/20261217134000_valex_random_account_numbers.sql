BEGIN;

-- 487 is a fixed VAlex identifier. It is not part of the account number.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS valex_identifier text NOT NULL DEFAULT '487';

ALTER TABLE public.buyer_wallet_identities
  ADD COLUMN IF NOT EXISTS valex_identifier text NOT NULL DEFAULT '487';

-- Remove the old +487-prefixed number format before assigning the new values.
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_valex_number_format_check;

ALTER TABLE public.buyer_wallet_identities
  DROP CONSTRAINT IF EXISTS buyer_wallet_identities_valex_number_check;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_valex_identifier_check;

ALTER TABLE public.buyer_wallet_identities
  DROP CONSTRAINT IF EXISTS buyer_wallet_identities_valex_identifier_check;

-- Random seven-digit account numbers. The advisory lock serializes generation,
-- while the unique index remains the final duplicate safeguard.
CREATE OR REPLACE FUNCTION public.next_valex_account_number()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_number text;
  v_attempts integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(487, 1);

  LOOP
    v_attempts := v_attempts + 1;
    IF v_attempts > 100 THEN
      RAISE EXCEPTION 'Impossible de générer un numéro de compte VAlex disponible.';
    END IF;

    v_number := (1000000 + floor(random() * 9000000)::bigint)::text;

    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE valex_number = v_number
    );
  END LOOP;

  RETURN v_number;
END;
$function$;

REVOKE ALL ON FUNCTION public.next_valex_account_number()
  FROM PUBLIC, anon, authenticated, service_role;

-- Temporarily remove the immutability trigger so this one-time migration can
-- safely replace every existing account number.
DROP TRIGGER IF EXISTS profiles_keep_valex_number_immutable
  ON public.profiles;

-- New accounts receive the fixed identifier and a random, non-zero-leading number.
CREATE OR REPLACE FUNCTION public.profiles_assign_valex_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.valex_identifier := '487';
    NEW.valex_number := public.next_valex_account_number();
    RETURN NEW;
  END IF;

  IF NEW.valex_number IS DISTINCT FROM OLD.valex_number
     OR NEW.valex_identifier IS DISTINCT FROM OLD.valex_identifier THEN
    RAISE EXCEPTION 'L’identifiant et le numéro VAlex sont permanents.';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_assign_valex_number()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_assign_valex_number_before_insert
  ON public.profiles;

CREATE TRIGGER profiles_assign_valex_number_before_insert
BEFORE INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_assign_valex_number();

-- Replace every current profile number, not only missing ones.
DO $renumber$
DECLARE
  profile_row record;
BEGIN
  FOR profile_row IN
    SELECT id
    FROM public.profiles
    ORDER BY created_at, id
  LOOP
    UPDATE public.profiles
    SET valex_identifier = '487',
        valex_number = public.next_valex_account_number()
    WHERE id = profile_row.id;
  END LOOP;
END;
$renumber$;

ALTER TABLE public.profiles
  ALTER COLUMN valex_identifier SET NOT NULL,
  ALTER COLUMN valex_number SET NOT NULL;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_valex_identifier_check
  CHECK (valex_identifier = '487');

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_valex_number_format_check
  CHECK (valex_number ~ '^[1-9][0-9]{6}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_valex_number_key
  ON public.profiles (valex_number);

-- Keep the historical wallet identity table synchronized with profiles.
INSERT INTO public.buyer_wallet_identities (user_id, valex_identifier, valex_number)
SELECT id, valex_identifier, valex_number
FROM public.profiles
ON CONFLICT (user_id) DO UPDATE
SET valex_identifier = EXCLUDED.valex_identifier,
    valex_number = EXCLUDED.valex_number;

ALTER TABLE public.buyer_wallet_identities
  ALTER COLUMN valex_identifier SET NOT NULL,
  ALTER COLUMN valex_number SET NOT NULL;

ALTER TABLE public.buyer_wallet_identities
  ADD CONSTRAINT buyer_wallet_identities_valex_identifier_check
  CHECK (valex_identifier = '487');

ALTER TABLE public.buyer_wallet_identities
  ADD CONSTRAINT buyer_wallet_identities_valex_number_check
  CHECK (valex_number ~ '^[1-9][0-9]{6}$');

CREATE UNIQUE INDEX IF NOT EXISTS buyer_wallet_identities_valex_number_key
  ON public.buyer_wallet_identities (valex_number);

-- Account number and identifier are mirrored for every new profile.
CREATE OR REPLACE FUNCTION public.profiles_sync_buyer_wallet_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  INSERT INTO public.buyer_wallet_identities (user_id, valex_identifier, valex_number)
  VALUES (NEW.id, NEW.valex_identifier, NEW.valex_number)
  ON CONFLICT (user_id) DO UPDATE
  SET valex_identifier = EXCLUDED.valex_identifier,
      valex_number = EXCLUDED.valex_number;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.profiles_sync_buyer_wallet_identity()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS profiles_sync_buyer_wallet_identity_after_insert
  ON public.profiles;

CREATE TRIGGER profiles_sync_buyer_wallet_identity_after_insert
AFTER INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_sync_buyer_wallet_identity();

-- The immutable rule applies to both values after the one-time renumbering.
DROP TRIGGER IF EXISTS profiles_keep_valex_number_immutable
  ON public.profiles;

CREATE TRIGGER profiles_keep_valex_number_immutable
BEFORE UPDATE OF valex_number, valex_identifier ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.profiles_assign_valex_number();

-- Return the identifier and account number as two independent fields.
CREATE OR REPLACE FUNCTION public.my_buyer_wallet_identity()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  current_number text;
  current_identifier text;
  current_role text;
  profile_created_at timestamptz;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour consulter votre identité VAlex.';
  END IF;

  SELECT valex_number, valex_identifier, role::text, created_at
  INTO current_number, current_identifier, current_role, profile_created_at
  FROM public.profiles
  WHERE id = me;

  IF current_number IS NULL OR current_identifier IS NULL THEN
    RAISE EXCEPTION 'Le profil VAlex de ce compte est introuvable.';
  END IF;

  RETURN jsonb_build_object(
    'configured', true,
    'valex_identifier', current_identifier,
    'valex_number', current_number,
    'account_type', 'valex_account',
    'role', current_role,
    'created_at', profile_created_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.my_buyer_wallet_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_buyer_wallet_identity()
  TO authenticated, service_role;

COMMENT ON COLUMN public.profiles.valex_identifier IS
  'Identifiant fixe VAlex 487, indépendant du numéro de compte.';
COMMENT ON COLUMN public.profiles.valex_number IS
  'Numéro de compte VAlex aléatoire à sept chiffres, sans préfixe.';

COMMIT;
