-- Let an existing signed-in user with no recorded age complete the
-- same 18+ self-attestation required during seller registration.
-- Never overwrite an existing age or permit an underage profile to self-upgrade.

CREATE OR REPLACE FUNCTION public.confirm_shop_age(p_age integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  current_age integer;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour confirmer votre âge.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND is_blocked) THEN
    RAISE EXCEPTION 'Ce compte est suspendu.';
  END IF;

  IF p_age IS NULL OR p_age < 18 OR p_age > 120 THEN
    RAISE EXCEPTION 'Vous devez avoir au moins 18 ans pour ouvrir une boutique.';
  END IF;

  SELECT age INTO current_age
  FROM public.profiles
  WHERE id = me
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable.';
  END IF;

  IF current_age IS NOT NULL THEN
    IF current_age < 18 THEN
      RAISE EXCEPTION 'Ce profil ne remplit pas la condition d’âge minimum.';
    END IF;
    RETURN;
  END IF;

  UPDATE public.profiles
  SET age = p_age
  WHERE id = me AND age IS NULL;
END
$function$;

REVOKE ALL ON FUNCTION public.confirm_shop_age(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_shop_age(integer) TO authenticated;
