-- Boutique officielle VAlex et produits importés (décisions du 31 décembre 2026).
--  1. Frais de livraison par département : la base les refusait alors que l'écran les propose.
--  2. Chrono de livraison : il suit le délai annoncé par chaque boutique.
--  3. Connecteur : modifier un prix et masquer un produit, avec accord séparé.
--  4. Origine privée des produits importés et rappel d'achat à chaque commande payée.
--  5. Plafond de 20 % : il ne s'applique plus quand la boutique a réglé ses prix par département.
--  6. Prix : plusieurs baisses permises ; une promotion s'affiche seulement si l'ancien prix a duré 7 jours.
-- Ces règles sont les mêmes pour toutes les boutiques, VAlex comprise.

-- ---------- 1. Frais par département ----------
ALTER TABLE public.shop_delivery DROP CONSTRAINT IF EXISTS shop_delivery_no_department_grid;

CREATE OR REPLACE FUNCTION public.valid_department_fees(p_fees jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
DECLARE e record;
BEGIN
  IF p_fees IS NULL OR jsonb_typeof(p_fees)<>'object' THEN RETURN false; END IF;
  FOR e IN SELECT key,value FROM jsonb_each(p_fees) LOOP
    IF e.key<>ALL(ARRAY['Artibonite','Centre','Grand''Anse','Nippes','Nord','Nord-Est','Nord-Ouest','Ouest','Sud','Sud-Est'])
       OR jsonb_typeof(e.value)<>'number'
       OR e.value::text !~ '^[0-9]{1,10}$' THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.max_department_fee(p_fees jsonb)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT coalesce(max(value::bigint),0)
  FROM jsonb_each_text(CASE WHEN jsonb_typeof(p_fees)='object' THEN p_fees ELSE '{}'::jsonb END);
$function$;

REVOKE ALL ON FUNCTION public.valid_department_fees(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.max_department_fee(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valid_department_fees(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.max_department_fee(jsonb) TO service_role;

ALTER TABLE public.shop_delivery DROP CONSTRAINT IF EXISTS shop_delivery_department_fees_valid;
ALTER TABLE public.shop_delivery ADD CONSTRAINT shop_delivery_department_fees_valid
  CHECK (public.valid_department_fees(dept_fees));

-- Le plafond de 20 % vaut pour un tarif unique ; une grille par département réglée par le vendeur en est libre.
-- L'acheteur voit toujours le montant avant de payer. Les frais propres à un article restent plafonnés.
CREATE OR REPLACE FUNCTION public.assert_product_shipping_fee_cap(p_product uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  p record;
  v_min_price bigint;
  d record;
BEGIN
  SELECT id,shop_id,status,base_price_cents,ship_mode,ship_fee_cents
    INTO p FROM public.products WHERE id=p_product;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT min(price_cents) INTO v_min_price
    FROM public.product_variants
   WHERE product_id=p_product AND price_cents>0;
  v_min_price:=coalesce(v_min_price,p.base_price_cents);

  IF p.ship_mode='fee' THEN
    IF coalesce(p.ship_fee_cents,0)<=0 THEN
      RAISE EXCEPTION 'Les frais de livraison de cet article doivent être positifs.';
    END IF;
    IF coalesce(p.ship_fee_cents,0)>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais de livraison ne peuvent pas dépasser 20%% du prix unitaire le plus bas.';
    END IF;
  END IF;

  IF p.status::text='published' AND p.ship_mode IS NULL THEN
    SELECT mode,fee_cents,dept_fees INTO d FROM public.shop_delivery WHERE shop_id=p.shop_id;
    IF FOUND AND d.mode='separate' AND d.dept_fees='{}'::jsonb AND coalesce(d.fee_cents,0)>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais habituels de la boutique dépassent 20%% du prix de cet article.';
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_shop_delivery_fee_cap_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_min_price bigint;
BEGIN
  IF NEW.mode='separate' AND NEW.dept_fees='{}'::jsonb AND coalesce(NEW.fee_cents,0)>0 THEN
    SELECT min(coalesce(v.min_price,p.base_price_cents)) INTO v_min_price
      FROM public.products p
      LEFT JOIN LATERAL (
        SELECT min(price_cents) AS min_price
          FROM public.product_variants
         WHERE product_id=p.id AND price_cents>0
      ) v ON true
     WHERE p.shop_id=NEW.shop_id AND p.status::text='published' AND p.ship_mode IS NULL;
    IF v_min_price IS NOT NULL AND NEW.fee_cents>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais de livraison de la boutique ne peuvent pas dépasser 20%% du prix unitaire le plus bas.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS shop_delivery_fee_cap ON public.shop_delivery;
CREATE TRIGGER shop_delivery_fee_cap
BEFORE INSERT OR UPDATE OF shop_id,mode,fee_cents,dept_fees
ON public.shop_delivery FOR EACH ROW
EXECUTE FUNCTION public.enforce_shop_delivery_fee_cap_trigger();

CREATE OR REPLACE FUNCTION public.enforce_order_delivery_fee_cap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if coalesce(new.subtotal_cents, 0) > 0
     and coalesce(new.shipping_cents, 0) > floor(new.subtotal_cents::numeric * 0.20)
     and not exists (
       select 1 from public.shop_delivery d
       where d.shop_id = new.shop_id and d.mode = 'separate' and d.dept_fees <> '{}'::jsonb
         and new.shipping_cents <= greatest(coalesce(d.fee_cents, 0), public.max_department_fee(d.dept_fees))
     ) then
    raise exception 'Les frais de livraison ne peuvent pas dépasser 20%% du sous-total des produits.';
  end if;
  return new;
end;
$function$;
REVOKE ALL ON FUNCTION public.enforce_order_delivery_fee_cap() FROM PUBLIC, anon, authenticated;

-- ---------- 2. Chrono propre à chaque boutique ----------
CREATE OR REPLACE FUNCTION private.delivery_label_hours(p_label text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE btrim(coalesce(p_label,''))
    WHEN '24h' THEN 24
    WHEN '48h' THEN 48
    WHEN '2 à 3 jours' THEN 72
    WHEN '3 à 5 jours' THEN 120
    WHEN '1 à 3 semaines' THEN 504
  END;
$function$;
REVOKE ALL ON FUNCTION private.delivery_label_hours(text) FROM PUBLIC, anon, authenticated;

-- SECURITY DEFINER : le chrono doit lire le délai quel que soit l'appelant.
CREATE OR REPLACE FUNCTION private.orders_start_delivery_clock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.seller_decision = 'accepted'
     and old.seller_decision is distinct from 'accepted'
     and new.due_by is null
     and coalesce(new.delivery_mode, '') <> 'relay' then
    -- « Sur rendez-vous » ou délai inconnu : durée générale du site.
    new.due_by := now() + make_interval(hours => coalesce(
      (select private.delivery_label_hours(d.delay_label) from public.shop_delivery d where d.shop_id = new.shop_id),
      (select nullif(value, '')::int from public.app_settings where key = 'order_delivery_hours'), 72));
  end if;
  return new;
end $function$;

-- ---------- 3. Connecteur ----------
DROP FUNCTION IF EXISTS public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean);
CREATE OR REPLACE FUNCTION public.valex_product_api_oauth_connection_activate(p_owner_id uuid, p_authorization_id text, p_key_hash text, p_allow_create boolean, p_allow_publish boolean, p_allow_update boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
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
  v_oauth_scopes text[];
  v_row private.product_api_keys;
BEGIN
  IF p_owner_id IS NULL
    OR p_authorization_id IS NULL
    OR char_length(p_authorization_id) NOT BETWEEN 12 AND 256
    OR p_key_hash IS NULL
    OR p_key_hash !~ '^[a-f0-9]{64}$'
    OR p_allow_create IS NULL
    OR p_allow_publish IS NULL
    OR p_allow_update IS NULL
    OR (p_allow_publish AND NOT p_allow_create)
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

  -- The MCP resource exposes email as its only identity/data scope.
  -- offline_access is accepted only for OAuth token refresh; it grants no
  -- additional VAlex data. openid, profile, phone and unknown scopes are denied.
  IF v_auth.scope IS NULL OR btrim(v_auth.scope)='' THEN
    RAISE EXCEPTION 'Le client OAuth demande un scope d’identité non autorisé.' USING ERRCODE='42501';
  END IF;
  v_oauth_scopes := regexp_split_to_array(btrim(v_auth.scope), '\s+');
  IF NOT ('email'=ANY(v_oauth_scopes))
    OR NOT (v_oauth_scopes <@ ARRAY['email','offline_access']::text[])
  THEN
    RAISE EXCEPTION 'Le client OAuth demande un scope d’identité non autorisé.' USING ERRCODE='42501';
  END IF;

  -- Supabase DCR may register a public client or a confidential client.
  -- Supabase validates confidential client secrets at /oauth/token. VAlex
  -- never reads, copies or returns the secret; it only verifies client metadata
  -- and accepts the supported authentication methods.
  SELECT * INTO v_client
  FROM auth.oauth_clients c
  WHERE c.id=v_auth.client_id
    AND c.deleted_at IS NULL
    AND (
      (c.client_type='public' AND c.token_endpoint_auth_method='none')
      OR
      (c.client_type='confidential'
        AND c.token_endpoint_auth_method IN ('client_secret_post','client_secret_basic')
        AND c.client_secret_hash IS NOT NULL)
    );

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
      AND 'products.read'=ANY(a.permissions)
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
      AND 'products.read'=ANY(a.permissions)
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
  -- Modifier un prix ou masquer un produit : accord séparé, propriétaire seulement.
  IF p_allow_update AND NOT v_owner_shop THEN
    RAISE EXCEPTION 'La modification OAuth est réservée au propriétaire de la boutique.' USING ERRCODE='42501';
  END IF;
  IF p_allow_update AND v_owner_shop THEN
    v_scopes := array_append(v_scopes,'products:update');
  END IF;

  IF v_client.client_name='Claude'
    AND v_client.registration_type='dynamic'
    AND v_client.client_type='confidential'
    AND v_client.token_endpoint_auth_method='client_secret_post'
    AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
  THEN
    -- Serialize reconnects for this one Claude app identity, regardless of DCR ID.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':oauth:claude',0));
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended(p_owner_id::text || ':' || v_client.id::text,0));
  END IF;

  v_label := left('OAuth - ' || coalesce(v_client.client_name,'Assistant IA'),64);
  v_prefix := 'oauth_' || left(replace(v_client.id::text,'-',''),8);

  -- Reuse an expired-but-not-revoked mapping. The partial unique index is
  -- intentionally based on revoked_at, so an expired mapping must be refreshed
  -- in place instead of inserting a second row for the same user/client pair.
  SELECT k.* INTO v_existing
  FROM private.product_api_keys k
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
  WHERE k.owner_id=p_owner_id
    AND k.auth_type='oauth'
    AND k.revoked_at IS NULL
    AND (
      k.oauth_client_id=v_client.id
      OR (
        v_client.client_name='Claude'
        AND v_client.registration_type='dynamic'
        AND v_client.client_type='confidential'
        AND v_client.token_endpoint_auth_method='client_secret_post'
        AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
        AND mapped.client_name='Claude'
        AND mapped.registration_type='dynamic'
        AND mapped.client_type='confidential'
        AND mapped.token_endpoint_auth_method='client_secret_post'
        AND mapped.client_secret_hash IS NOT NULL
        AND mapped.redirect_uris='https://claude.ai/api/mcp/auth_callback'
      )
    )
  ORDER BY (k.oauth_client_id=v_client.id) DESC,k.created_at DESC
  LIMIT 1
  FOR UPDATE OF k;

  IF v_existing.id IS NOT NULL THEN
    IF v_client.client_name='Claude'
      AND v_client.registration_type='dynamic'
      AND v_client.client_type='confidential'
      AND v_client.token_endpoint_auth_method='client_secret_post'
      AND v_client.redirect_uris='https://claude.ai/api/mcp/auth_callback'
    THEN
      -- Keep a single revocable VAlex permission row for all approved DCR IDs
      -- that represent this exact Claude application identity.
      UPDATE private.product_api_keys duplicate
      SET revoked_at=now()
      FROM auth.oauth_clients duplicate_client
      WHERE duplicate.oauth_client_id=duplicate_client.id
        AND duplicate.owner_id=p_owner_id
        AND duplicate.auth_type='oauth'
        AND duplicate.revoked_at IS NULL
        AND duplicate.id<>v_existing.id
        AND duplicate_client.deleted_at IS NULL
        AND duplicate_client.client_name='Claude'
        AND duplicate_client.registration_type='dynamic'
        AND duplicate_client.client_type='confidential'
        AND duplicate_client.token_endpoint_auth_method='client_secret_post'
        AND duplicate_client.client_secret_hash IS NOT NULL
        AND duplicate_client.redirect_uris='https://claude.ai/api/mcp/auth_callback';
    END IF;

    UPDATE private.product_api_keys
    SET key_hash=p_key_hash,
        key_prefix=v_prefix,
        scopes=v_scopes,
        expires_at=NULL,
        oauth_client_id=v_client.id,
        oauth_client_name=left(coalesce(v_client.client_name,'Assistant IA'),120),
        label=v_label
    WHERE id=v_existing.id
    RETURNING * INTO v_row;
  ELSE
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
REVOKE ALL ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_oauth_connection_activate(uuid,text,text,boolean,boolean,boolean) TO service_role;

-- Clé active + droit demandé + propriétaire de la boutique.
CREATE OR REPLACE FUNCTION private.product_api_owner_check(p_api_key_id uuid, p_shop_id uuid, p_scope text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE v_owner uuid;
BEGIN
  SELECT k.owner_id INTO v_owner
  FROM private.product_api_keys k
  JOIN public.shops s ON s.id=p_shop_id AND s.owner_id=k.owner_id AND s.is_demo=false
  JOIN public.profiles p ON p.id=k.owner_id AND p.is_blocked=false
  WHERE k.id=p_api_key_id AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
    AND p_scope=ANY(k.scopes);
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Action réservée au propriétaire de la boutique, avec l’autorisation correspondante.' USING ERRCODE='42501';
  END IF;
  RETURN v_owner;
END;
$function$;
REVOKE ALL ON FUNCTION private.product_api_owner_check(uuid,uuid,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_hide(p_api_key_id uuid, p_product_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  p public.products;
  v_owner uuid;
BEGIN
  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR p.is_demo THEN RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE='42501'; END IF;
  v_owner := private.product_api_owner_check(p_api_key_id,p.shop_id,'products:update');
  IF p.status::text='suspended' THEN
    RAISE EXCEPTION 'Ce produit est suspendu par VAlex.' USING ERRCODE='42501';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  -- Masquer = retour en brouillon : rien n'est supprimé, et la publication le remet en ligne.
  UPDATE public.products SET status='draft' WHERE id=p.id AND status='published';
  RETURN jsonb_build_object('object','valex.product','product_id',p.id,'product_code',p.public_code,
    'status','draft','was_published',p.status::text='published');
END;
$function$;
REVOKE ALL ON FUNCTION public.valex_product_api_product_hide(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_hide(uuid,uuid) TO service_role;

-- ---------- 4. Origine privée et rappel d'achat ----------
CREATE TABLE IF NOT EXISTS private.product_sources(
  product_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  source_url text NOT NULL CHECK (source_url ~ '^https://[^[:space:]]+$' AND char_length(source_url)<=1000),
  source_seller text CHECK (char_length(source_seller)<=160),
  source_variant text CHECK (char_length(source_variant)<=200),
  ships_from text CHECK (char_length(ships_from)<=80),
  purchase_price_usd_cents bigint NOT NULL CHECK (purchase_price_usd_cents>0),
  other_costs_usd_cents bigint NOT NULL DEFAULT 0 CHECK (other_costs_usd_cents>=0),
  weight_grams integer NOT NULL CHECK (weight_grams BETWEEN 1 AND 500000),
  checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.product_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.product_sources FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE private.product_sources IS 'Lien, vendeur et coût d’achat des produits importés. Jamais affiché aux acheteurs.';

CREATE OR REPLACE FUNCTION public.valex_product_api_source_set(p_api_key_id uuid, p_product_id uuid, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE
  v_shop uuid;
  r private.product_sources;
BEGIN
  SELECT shop_id INTO v_shop FROM public.products WHERE id=p_product_id AND is_demo=false;
  IF v_shop IS NULL THEN RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE='42501'; END IF;
  PERFORM private.product_api_owner_check(p_api_key_id,v_shop,'products:update');
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_payload) x(k) WHERE x.k<>ALL(ARRAY['source_url','source_seller',
      'source_variant','ships_from','purchase_price_usd_cents','other_costs_usd_cents','weight_grams'])
  ) THEN RAISE EXCEPTION 'Champs d’origine invalides.' USING ERRCODE='22023'; END IF;

  INSERT INTO private.product_sources AS t(product_id,source_url,source_seller,source_variant,ships_from,
    purchase_price_usd_cents,other_costs_usd_cents,weight_grams)
  VALUES(p_product_id,btrim(p_payload->>'source_url'),nullif(btrim(p_payload->>'source_seller'),''),
    nullif(btrim(p_payload->>'source_variant'),''),nullif(btrim(p_payload->>'ships_from'),''),
    (p_payload->>'purchase_price_usd_cents')::bigint,
    coalesce((p_payload->>'other_costs_usd_cents')::bigint,0),(p_payload->>'weight_grams')::integer)
  ON CONFLICT(product_id) DO UPDATE SET source_url=EXCLUDED.source_url,source_seller=EXCLUDED.source_seller,
    source_variant=EXCLUDED.source_variant,ships_from=EXCLUDED.ships_from,
    purchase_price_usd_cents=EXCLUDED.purchase_price_usd_cents,
    other_costs_usd_cents=EXCLUDED.other_costs_usd_cents,weight_grams=EXCLUDED.weight_grams,checked_at=now()
  RETURNING * INTO r;
  RETURN to_jsonb(r)||jsonb_build_object('object','valex.product_source');
END;
$function$;

CREATE OR REPLACE FUNCTION public.valex_product_api_source_list(p_api_key_id uuid, p_shop_id uuid, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE v jsonb; v_total bigint;
BEGIN
  PERFORM private.product_api_owner_check(p_api_key_id,p_shop_id,'products:update');
  SELECT count(*) INTO v_total FROM private.product_sources s JOIN public.products p ON p.id=s.product_id WHERE p.shop_id=p_shop_id;
  -- Les prix vérifiés depuis le plus longtemps d'abord ; « sold » sert à vérifier plus souvent ce qui se vend.
  SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.checked_at,q.product_id),'[]'::jsonb) INTO v FROM (
    SELECT s.*,p.title,p.status::text AS status,p.base_price_cents,p.price_drop_count,
      (SELECT coalesce(sum(i.qty),0) FROM public.order_items i JOIN public.orders o ON o.id=i.order_id
        WHERE i.product_id=p.id AND o.payment_status='received' AND o.status::text<>'cancelled') AS sold
    FROM private.product_sources s JOIN public.products p ON p.id=s.product_id
    WHERE p.shop_id=p_shop_id
    ORDER BY s.checked_at,s.product_id
    LIMIT least(greatest(coalesce(p_limit,50),1),100) OFFSET greatest(coalesce(p_offset,0),0)
  ) q;
  RETURN jsonb_build_object('object','list','data',v,'total_count',v_total);
END;
$function$;
REVOKE ALL ON FUNCTION public.valex_product_api_source_set(uuid,uuid,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_source_list(uuid,uuid,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_source_set(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_source_list(uuid,uuid,integer,integer) TO service_role;

-- Quand une commande est payée, le propriétaire reçoit la liste exacte à acheter.
CREATE OR REPLACE FUNCTION private.notify_import_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE v_owner uuid; v_items jsonb; v_body text;
BEGIN
  IF NEW.payment_status IS DISTINCT FROM 'received' OR NEW.status::text='cancelled' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.payment_status IS NOT DISTINCT FROM NEW.payment_status THEN RETURN NEW; END IF;
  BEGIN
    SELECT jsonb_agg(jsonb_build_object('product_id',i.product_id,'title',i.title,'variant',i.variant_label,
        'qty',i.qty,'source_url',s.source_url,'source_seller',s.source_seller,'source_variant',s.source_variant,
        'purchase_price_usd_cents',s.purchase_price_usd_cents) ORDER BY i.title),
      string_agg(i.qty||' × '||i.title||coalesce(' ('||coalesce(s.source_variant,i.variant_label)||')','')
        ||' : '||to_char(s.purchase_price_usd_cents/100.0,'FM999999990.00')||' $ pièce'||E'\n'||s.source_url,E'\n\n' ORDER BY i.title)
    INTO v_items,v_body
    FROM public.order_items i JOIN private.product_sources s ON s.product_id=i.product_id
    WHERE i.order_id=NEW.id;
    IF v_items IS NULL THEN RETURN NEW; END IF;
    SELECT owner_id INTO v_owner FROM public.shops WHERE id=NEW.shop_id;
    PERFORM public.notify_user(v_owner,'order_import_purchase','À acheter pour la commande '||NEW.number,
      'Vérifiez le prix et la disponibilité, acceptez la commande, puis achetez :'||E'\n\n'||v_body,
      'import-purchase:'||NEW.id::text,
      jsonb_build_object('url','/#/commandes','order_id',NEW.id,'order_number',NEW.number,'items',v_items));
  EXCEPTION WHEN OTHERS THEN
    -- Un rappel raté ne bloque jamais un paiement.
    RAISE WARNING 'notify_import_purchase: %',SQLERRM;
  END;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.notify_import_purchase() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS orders_import_purchase ON public.orders;
CREATE TRIGGER orders_import_purchase
AFTER INSERT OR UPDATE OF payment_status ON public.orders
FOR EACH ROW EXECUTE FUNCTION private.notify_import_purchase();

-- ---------- 6. Plusieurs baisses de prix ----------
CREATE OR REPLACE FUNCTION public.guard_product()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_views bigint;
begin
  -- Passage réservé aux fonctions de comptage : seul le compteur de vues change.
  if tg_op = 'UPDATE' and current_setting('valex.count_view', true) = 'on' then
    v_views := new.views;
    new := old;
    new.views := greatest(coalesce(v_views, 0), coalesce(old.views, 0));
    return new;
  end if;
  new.updated_at := now();
  if not public.is_admin() then
    if tg_op = 'INSERT' then
      new.is_demo := false; new.views := 0;
      -- pas d'« ancien prix » inventé : le prix barré naît seulement d'une vraie baisse
      new.compare_at_cents := null; new.price_drop_count := 0; new.price_set_at := now();
    else
      new.is_demo := old.is_demo; new.views := old.views;
      if old.status = 'suspended' then new.status := 'suspended'; end if;
      new.price_drop_count := old.price_drop_count; new.compare_at_cents := old.compare_at_cents; new.price_set_at := old.price_set_at;
      if new.base_price_cents < old.base_price_cents then
        new.price_drop_count := old.price_drop_count + 1;
        -- une baisse ne devient une promo affichée que si l'ancien prix a duré 7 jours ;
        -- une promo déjà vraie garde son ancien prix si le vendeur baisse encore.
        if now() - old.price_set_at >= interval '7 days' then new.compare_at_cents := old.base_price_cents; end if;
        new.price_set_at := now();
      elsif new.base_price_cents > old.base_price_cents then
        new.compare_at_cents := null; new.price_set_at := now();
      end if;
    end if;
    if new.status = 'suspended' and (tg_op = 'INSERT' or old.status <> 'suspended') then new.status := 'draft'; end if;
  end if;
  if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  return new;
end $function$;
