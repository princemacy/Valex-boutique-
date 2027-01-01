-- Décisions de la propriétaire, 31 décembre 2026 (soir).
--  1. Le plafond de 20 % des frais de livraison est supprimé pour toutes les boutiques.
--     Les frais se règlent par produit ; les paramètres de la boutique servent seulement quand rien n'est indiqué.
--     Restent : montant positif, maximum de 50 000 gourdes par produit, montant affiché avant le paiement.
--  2. Le connecteur peut fixer les frais propres à un produit, et garde la preuve du droit d'utiliser les photos.
--  3. Visibilité : le vendeur accepte ou refuse que VAlex montre ses produits sur les réseaux sociaux.

-- ---------- 1. Fin du plafond de 20 % ----------
CREATE OR REPLACE FUNCTION public.assert_product_shipping_fee_cap(p_product uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.products WHERE id=p_product AND ship_mode='fee' AND coalesce(ship_fee_cents,0)<=0) THEN
    RAISE EXCEPTION 'Les frais de livraison de cet article doivent être positifs.';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_shop_delivery_fee_cap_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN NEW;
END;
$function$;

-- Le montant vient toujours de place_order, jamais de l'acheteur.
CREATE OR REPLACE FUNCTION public.enforce_order_delivery_fee_cap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return new;
end;
$function$;

-- ---------- 2. Connecteur : frais par produit et droit sur les photos ----------
DO $patch$
DECLARE
  f record;
  d text;
  pairs text[][];
  i int;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.valex_product_api_product_create(uuid,uuid,text,jsonb)'),
    ('public.valex_product_api_product_update(uuid,uuid,jsonb)'),
    ('public.valex_product_api_source_set(uuid,uuid,jsonb)')) x(sig)
  LOOP
    d := pg_get_functiondef(f.sig::regprocedure);
    IF d ~ 'photo_rights|''ship_fee_cents''' THEN CONTINUE; END IF;
    IF f.sig LIKE '%source_set%' THEN
      pairs := ARRAY[
        ARRAY['''other_costs_usd_cents'',''weight_grams''])','''other_costs_usd_cents'',''weight_grams'',''photo_rights''])'],
        ARRAY['purchase_price_usd_cents,other_costs_usd_cents,weight_grams)','purchase_price_usd_cents,other_costs_usd_cents,weight_grams,photo_rights)'],
        ARRAY['(p_payload->>''weight_grams'')::integer)','(p_payload->>''weight_grams'')::integer,nullif(btrim(p_payload->>''photo_rights''),''''))'],
        ARRAY['weight_grams=EXCLUDED.weight_grams,','weight_grams=EXCLUDED.weight_grams,photo_rights=coalesce(EXCLUDED.photo_rights,t.photo_rights),']];
    ELSIF f.sig LIKE '%create%' THEN
      pairs := ARRAY[
        ARRAY[E'''color_label'',''search_tags''\n  ]::text[]',E'''color_label'',''search_tags'',''ship_fee_cents''\n  ]::text[]'],
        ARRAY[E'    null,false,null,null,null\n',E'    null,false,\n    CASE WHEN p_payload->>''ship_fee_cents'' IS NULL THEN NULL WHEN (p_payload->>''ship_fee_cents'')::bigint=0 THEN ''included'' ELSE ''fee'' END,\n    nullif((p_payload->>''ship_fee_cents'')::bigint,0),null\n']];
    ELSE
      pairs := ARRAY[
        ARRAY[E'''color_label'',''search_tags''\n  ]::text[]',E'''color_label'',''search_tags'',''ship_fee_cents''\n  ]::text[]'],
        ARRAY[E'    updated_at=now()\n  WHERE id=p.id',E'    ship_mode=CASE WHEN NOT p_payload ? ''ship_fee_cents'' THEN ship_mode WHEN p_payload->>''ship_fee_cents'' IS NULL THEN NULL WHEN (p_payload->>''ship_fee_cents'')::bigint=0 THEN ''included'' ELSE ''fee'' END,\n    ship_fee_cents=CASE WHEN p_payload ? ''ship_fee_cents'' THEN nullif((p_payload->>''ship_fee_cents'')::bigint,0) ELSE ship_fee_cents END,\n    updated_at=now()\n  WHERE id=p.id']];
    END IF;
    FOR i IN 1..array_length(pairs,1) LOOP
      IF length(d)-length(replace(d,pairs[i][1],''))<>length(pairs[i][1]) THEN
        RAISE EXCEPTION 'Repère % absent ou répété dans %', i, f.sig;
      END IF;
      d := replace(d,pairs[i][1],pairs[i][2]);
    END LOOP;
    EXECUTE d;
  END LOOP;
END $patch$;

ALTER TABLE private.product_sources ADD COLUMN IF NOT EXISTS photo_rights text CHECK (char_length(photo_rights)<=500);
COMMENT ON COLUMN private.product_sources.photo_rights IS 'Qui a autorisé l’usage des photos, où et quand. Vide = photos interdites.';

-- Un produit importé ne reçoit une photo par lien que si le droit de l'utiliser est noté.
CREATE OR REPLACE FUNCTION public.valex_product_api_photo_rights_ok(p_api_key_id uuid, p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
  SELECT EXISTS (SELECT 1 FROM private.product_api_keys k JOIN public.products p ON p.id=p_product_id
      JOIN public.shops s ON s.id=p.shop_id AND s.owner_id=k.owner_id
      WHERE k.id=p_api_key_id AND k.revoked_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM private.product_sources x WHERE x.product_id=p_product_id AND x.photo_rights IS NULL);
$function$;
REVOKE ALL ON FUNCTION public.valex_product_api_photo_rights_ok(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_photo_rights_ok(uuid,uuid) TO service_role;

-- ---------- 3. Visibilité sur les réseaux sociaux ----------
-- Chaque choix est gardé ; le plus récent compte. Sans choix, c'est non.
CREATE TABLE IF NOT EXISTS public.shop_visibility_choices(
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  allowed boolean NOT NULL,
  decided_by uuid NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_visibility_choices_latest ON public.shop_visibility_choices(shop_id,id DESC);
ALTER TABLE public.shop_visibility_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_visibility_choices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shop_visibility_choices TO authenticated;
DO $policy$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.shop_visibility_choices'::regclass AND polname='visibilité: lecture') THEN
    CREATE POLICY "visibilité: lecture" ON public.shop_visibility_choices FOR SELECT TO authenticated
      USING (public.owns_shop(shop_id) OR public.is_admin());
  END IF;
END $policy$;

CREATE OR REPLACE FUNCTION public.shop_visibility_set(p_shop uuid, p_allowed boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR p_allowed IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.shops WHERE id=p_shop AND owner_id=auth.uid() AND is_demo=false
  ) THEN
    RAISE EXCEPTION 'Seul le propriétaire de la boutique peut faire ce choix.' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.shop_visibility_choices(shop_id,allowed,decided_by) VALUES(p_shop,p_allowed,auth.uid());
  RETURN p_allowed;
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_visibility_set(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_visibility_set(uuid,boolean) TO authenticated;
