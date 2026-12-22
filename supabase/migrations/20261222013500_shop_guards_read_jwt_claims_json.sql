-- Même correctif que 20261222011500 pour les règles boutiques : lire le rôle aussi dans
-- request.jwt.claims (JSON). shop_ai_review_decide gère déjà ce cas autrement et reste inchangée.
DO $$
DECLARE
  fn text;
  def text;
  newdef text;
  old_re constant text := 'current_setting\(''request\.jwt\.claim\.role'',\s*true\)';
  new_expr constant text := 'COALESCE(NULLIF(current_setting(''request.jwt.claim.role'', true), ''''), NULLIF(current_setting(''request.jwt.claims'', true), '''')::jsonb ->> ''role'')';
BEGIN
  FOREACH fn IN ARRAY ARRAY['guard_shop','influencer_ambassador_ai_review_save','service_state'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = fn;
    IF def IS NULL OR def !~ old_re THEN
      RAISE EXCEPTION 'Fonction % introuvable ou déjà modifiée', fn;
    END IF;
    newdef := regexp_replace(def, old_re, new_expr, 'g');
    EXECUTE newdef;
  END LOOP;
END $$;
