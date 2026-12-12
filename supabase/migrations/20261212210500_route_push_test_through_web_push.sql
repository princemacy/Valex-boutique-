-- VAlex: le bouton de test doit utiliser le meme canal Web Push que les notifications reelles.
-- L'ancien push_test() utilisait un mécanisme de notification obsolète et ne testait pas push_subscriptions.
CREATE OR REPLACE FUNCTION public.push_test()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Connexion requise.';
  END IF;

  PERFORM public.notify_user(
    v_user,
    'system_test',
    'VAlex fonctionne',
    'Ceci est une notification de test envoyee par le systeme Web Push de VAlex.',
    'push-test:' || v_user::text || ':' || gen_random_uuid()::text,
    jsonb_build_object('url', '/#/notifications', 'source', 'user_test')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.push_test() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.push_test() TO authenticated;
