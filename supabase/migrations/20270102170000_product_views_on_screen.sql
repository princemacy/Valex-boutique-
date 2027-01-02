-- Un produit affiché à l'écran compte comme une vue, sans ouvrir sa fiche.
-- Un seul appel enregistre tout un lot de produits : le téléphone n'envoie pas
-- une requête par carte et le quota général de la personne n'est pas épuisé.
-- Même règle que count_content_view : une vue par personne, par produit et par jour.
CREATE OR REPLACE FUNCTION public.count_product_views(p_ids uuid[], p_visitor text DEFAULT NULL::text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  v_viewer_hash text;
  v_ids uuid[];
  v_headers json := '{}'::json;
  v_ip text;
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RETURN 0;
  END IF;
  IF cardinality(p_ids) > 60 THEN
    RAISE EXCEPTION 'Trop de produits dans un seul envoi.' USING ERRCODE = '22023';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_viewer_hash := md5('user:' || auth.uid()::text);
  ELSIF p_visitor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_viewer_hash := md5('visitor:' || lower(p_visitor));
  ELSE
    RETURN 0;
  END IF;

  BEGIN
    PERFORM private.take_limit('product_views_batch', 300, interval '10 minutes');
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM LIKE 'Trop de demandes.%' THEN
        RETURN 0;
      END IF;
      RAISE;
  END;

  -- Produits publics, pas encore vus aujourd'hui par cette personne.
  -- On lit les tables et non la vue catalog_products : celle-ci appelle product_sold,
  -- qui consomme une unité du quota de la personne pour chaque produit lu.
  SELECT array_agg(cp.id ORDER BY cp.id) INTO v_ids
  FROM public.products cp
  JOIN public.shops s ON s.id = cp.shop_id
  WHERE cp.id = ANY (p_ids)
    AND cp.status = 'published' AND s.is_active AND s.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM private.content_view_dedup d
      WHERE d.content_type = 'product' AND d.content_id = cp.id
        AND d.view_day = current_date AND d.viewer_hash = v_viewer_hash
    );
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  -- Changer d'identifiant de visiteur ne permet pas de gonfler un produit :
  -- 20 vues au plus par produit et par connexion toutes les 10 minutes.
  -- (Plusieurs téléphones partagent souvent la même adresse chez un opérateur.)
  -- Le préfixe « api: » fait nettoyer ces lignes par la tâche existante.
  BEGIN
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  EXCEPTION WHEN others THEN
    v_headers := '{}'::json;
  END;
  v_ip := coalesce(nullif(btrim(v_headers->>'cf-connecting-ip'), ''), 'anon');

  WITH hit AS (
    INSERT INTO private.rpc_limits AS rl (key, window_start, hits)
    SELECT 'api:pview:' || x.id::text || ':' || md5(v_ip), now(), 1
    FROM unnest(v_ids) AS x(id)
    ORDER BY x.id
    ON CONFLICT (key) DO UPDATE SET
      hits = CASE WHEN rl.window_start < now() - interval '10 minutes' THEN 1 ELSE rl.hits + 1 END,
      window_start = CASE WHEN rl.window_start < now() - interval '10 minutes' THEN now() ELSE rl.window_start END
    RETURNING rl.key, rl.hits
  )
  SELECT array_agg(split_part(key, ':', 3)::uuid ORDER BY split_part(key, ':', 3)::uuid) INTO v_ids
  FROM hit WHERE hits <= 20;
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  -- Verrous toujours pris dans le même ordre : deux visiteurs ne se bloquent pas.
  PERFORM 1 FROM public.products p
  WHERE p.id = ANY (v_ids) ORDER BY p.id FOR NO KEY UPDATE;

  WITH ins AS (
    INSERT INTO private.content_view_dedup (content_type, content_id, view_day, viewer_hash)
    SELECT 'product', p.id, current_date, v_viewer_hash
    FROM public.products p
    WHERE p.id = ANY (v_ids) AND p.status = 'published'
    ORDER BY p.id
    ON CONFLICT DO NOTHING
    RETURNING content_id
  )
  SELECT array_agg(content_id ORDER BY content_id) INTO v_ids FROM ins;
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  PERFORM set_config('valex.count_view', 'on', true);
  UPDATE public.products SET views = coalesce(views, 0) + 1 WHERE id = ANY (v_ids);
  PERFORM set_config('valex.count_view', 'off', true);

  INSERT INTO public.product_view_days (product_id, day, n)
  SELECT x.id, current_date, 1 FROM unnest(v_ids) AS x(id) ORDER BY x.id
  ON CONFLICT (product_id, day)
  DO UPDATE SET n = public.product_view_days.n + 1;

  RETURN cardinality(v_ids);
END
$function$;

REVOKE ALL ON FUNCTION public.count_product_views(uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.count_product_views(uuid[], text) TO anon, authenticated, service_role;
