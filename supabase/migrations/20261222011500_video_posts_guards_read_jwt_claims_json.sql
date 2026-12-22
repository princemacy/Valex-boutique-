-- PostgREST ne renseigne plus le réglage historique request.jwt.claim.role ; il fournit
-- seulement request.jwt.claims (JSON). Les triggers de video_posts ne reconnaissaient donc
-- plus le service_role : la modération automatique recevait 403 (42501) et la vidéo
-- restait « pending ». On lit le rôle dans les deux emplacements (même logique que auth.role()).
DO $$
DECLARE
  fn text;
  def text;
  newdef text;
  old_expr constant text := 'current_setting(''request.jwt.claim.role'', true)';
  new_expr constant text := 'COALESCE(NULLIF(current_setting(''request.jwt.claim.role'', true), ''''), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'')';
BEGIN
  FOREACH fn IN ARRAY ARRAY['video_posts_guard_moderation','video_posts_guard_publication_type','video_posts_guard_requested_product'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = fn;
    IF def IS NULL OR position(old_expr IN def) = 0 THEN
      RAISE EXCEPTION 'Fonction % introuvable ou déjà modifiée', fn;
    END IF;
    newdef := replace(def, old_expr, new_expr);
    EXECUTE newdef;
  END LOOP;
END $$;
