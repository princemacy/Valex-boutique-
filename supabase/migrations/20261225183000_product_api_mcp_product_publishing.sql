-- VAlex: extend scoped Product API / MCP from read-only lookup to guarded product drafts.
-- API keys are service-only credentials. Every write RPC re-checks key state and the
-- live shop permissions, then sets a transaction-local actor claim before calling the
-- existing product/media lifecycle functions. No service key or API secret reaches clients.

ALTER TABLE private.product_api_keys
  DROP CONSTRAINT IF EXISTS product_api_keys_scopes_check;

ALTER TABLE private.product_api_keys
  ADD CONSTRAINT product_api_keys_scopes_check CHECK (
    scopes <@ ARRAY[
      'products:read:public',
      'products:read:owned',
      'mcp:products:read',
      'products:create',
      'media:upload',
      'mcp:products:write',
      'products:publish'
    ]::text[]
  );

CREATE TABLE IF NOT EXISTS private.product_api_idempotency (
  api_key_id uuid NOT NULL REFERENCES private.product_api_keys(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 128),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{32}$'),
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (api_key_id, idempotency_key)
);
ALTER TABLE private.product_api_idempotency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.product_api_idempotency FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.valex_product_api_key_create(
  p_owner_id uuid,
  p_label text,
  p_key_prefix text,
  p_key_hash text,
  p_scopes text[],
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  v_active integer;
  v_row private.product_api_keys;
  v_can_use boolean := false;
  v_can_publish boolean := false;
  v_scopes text[] := coalesce(p_scopes, ARRAY[]::text[]);
BEGIN
  IF p_owner_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles WHERE id=p_owner_id AND is_blocked=true
  ) THEN RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501'; END IF;
  IF p_owner_id IS NULL
    OR char_length(trim(p_label)) NOT BETWEEN 2 AND 64
    OR p_key_prefix IS NULL
    OR p_key_hash IS NULL
    OR char_length(p_key_hash) <> 64
    OR coalesce(cardinality(v_scopes), 0) = 0
    OR NOT (v_scopes <@ ARRAY[
      'products:read:public',
      'products:read:owned',
      'mcp:products:read',
      'products:create',
      'media:upload',
      'mcp:products:write',
      'products:publish'
    ]::text[])
    OR NOT (v_scopes && ARRAY[
      'products:read:public','products:read:owned','mcp:products:read',
      'products:create','mcp:products:write'
    ]::text[])
    OR ('media:upload' = ANY(v_scopes) AND NOT ('products:create' = ANY(v_scopes)))
    OR ('products:publish' = ANY(v_scopes) AND NOT ('products:create' = ANY(v_scopes)))
    OR (p_expires_at IS NOT NULL AND p_expires_at <= now())
  THEN
    RAISE EXCEPTION 'Invalid API key parameters' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.shops s
    WHERE s.owner_id = p_owner_id AND s.is_demo = false
  ) OR EXISTS (
    SELECT 1
    FROM public.influencer_shop_access a
    JOIN public.shops s ON s.id = a.shop_id
    WHERE a.influencer_id = p_owner_id
      AND a.status = 'active'
      AND a.permissions @> ARRAY['products.create','media.manage']::text[]
      AND s.is_demo = false
      AND private.influencer_program_user_is_approved(p_owner_id)
  ) OR EXISTS (
    SELECT 1
    FROM public.seller_partner_agreements a
    JOIN public.shops s ON s.id = a.shop_id AND s.owner_id = a.seller_id
    WHERE a.partner_id = p_owner_id
      AND a.status = 'active'
      AND a.accepted_terms = true
      AND a.starts_at <= now()
      AND a.ends_at > now()
      AND a.permissions @> ARRAY['products.create','media.manage']::text[]
      AND s.is_demo = false
  ) INTO v_can_use;

  IF NOT v_can_use THEN
    RAISE EXCEPTION 'Une boutique ou une autorisation partenaire active est requise.' USING ERRCODE = '42501';
  END IF;

  IF 'products:publish' = ANY(v_scopes) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.owner_id = p_owner_id AND s.is_demo = false
    ) INTO v_can_publish;
    IF NOT v_can_publish THEN
      RAISE EXCEPTION 'La publication API est réservée au propriétaire de la boutique.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT count(*) INTO v_active
  FROM private.product_api_keys k
  WHERE k.owner_id = p_owner_id
    AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at > now());

  IF v_active >= 5 THEN
    RAISE EXCEPTION 'Limite de cinq clés actives atteinte.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO private.product_api_keys(
    owner_id,label,key_prefix,key_hash,scopes,expires_at,rate_limit_per_minute
  )
  VALUES (
    p_owner_id,trim(p_label),p_key_prefix,p_key_hash,v_scopes,p_expires_at,60
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id',v_row.id,'label',v_row.label,'key_prefix',v_row.key_prefix,
    'scopes',v_row.scopes,'rate_limit_per_minute',v_row.rate_limit_per_minute,
    'created_at',v_row.created_at,'expires_at',v_row.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_create(
  p_api_key_id uuid,
  p_shop_id uuid,
  p_idempotency_key text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  v_shop public.shops;
  v_owner uuid;
  v_hash text;
  v_cached private.product_api_idempotency;
  v_category uuid;
  v_title text;
  v_description text;
  v_condition text;
  v_price bigint;
  v_stock integer;
  v_product uuid;
  v_code text;
  v_result jsonb;
  v_allowed text[] := ARRAY[
    'title','description','category_id','base_price_cents','stock','condition',
    'audience','occasions','age_group','kid_gender','plus_size','barcode',
    'sell_unit','units_per_pack','minimum_order_quantity','max_per_buyer',
    'piece_mode','included_pieces','delivery_scope','delivery_departments',
    'product_type','color_label','search_tags'
  ]::text[];
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id = p_api_key_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at > now())
  FOR UPDATE;
  IF k.id IS NULL THEN RAISE EXCEPTION 'Clé API invalide.' USING ERRCODE='42501'; END IF;
  IF NOT ('products:create' = ANY(k.scopes) OR 'mcp:products:write' = ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de création absente.' USING ERRCODE='42501';
  END IF;
  IF p_shop_id IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Données de produit invalides.' USING ERRCODE='22023';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) NOT BETWEEN 8 AND 128 THEN
    RAISE EXCEPTION 'Une clé Idempotency-Key de 8 à 128 caractères est requise.' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_payload) AS x(key)
    WHERE NOT (x.key = ANY(v_allowed))
  ) THEN
    RAISE EXCEPTION 'Champ produit non autorisé.' USING ERRCODE='22023';
  END IF;

  v_hash := md5(p_shop_id::text || ':' || p_payload::text);
  PERFORM pg_advisory_xact_lock(hashtext(k.id::text || ':' || p_idempotency_key));
  SELECT * INTO v_cached FROM private.product_api_idempotency
  WHERE api_key_id = k.id AND idempotency_key = p_idempotency_key
  FOR UPDATE;
  IF v_cached.api_key_id IS NOT NULL THEN
    IF v_cached.request_hash <> v_hash THEN
      RAISE EXCEPTION 'Cette clé Idempotency-Key a déjà servi avec un autre contenu.' USING ERRCODE='22023';
    END IF;
    RETURN v_cached.response_body || jsonb_build_object('idempotent_replay',true);
  END IF;

  v_owner := k.owner_id;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  SELECT * INTO v_shop FROM public.shops WHERE id = p_shop_id;
  IF v_shop.id IS NULL OR v_shop.is_demo = true OR v_shop.status::text <> 'approved' OR v_shop.is_active <> true THEN
    RAISE EXCEPTION 'Boutique inexistante, inactive ou non approuvée.' USING ERRCODE='42501';
  END IF;
  IF NOT (public.owns_shop(p_shop_id) OR private.influencer_shop_has_permission(p_shop_id,'products.create')) THEN
    RAISE EXCEPTION 'Le propriétaire ne vous a pas autorisé à créer des produits dans cette boutique.' USING ERRCODE='42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=v_owner AND p.is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;

  v_title := btrim(coalesce(p_payload->>'title',''));
  v_description := btrim(coalesce(p_payload->>'description',''));
  v_category := nullif(p_payload->>'category_id','')::uuid;
  v_price := nullif(p_payload->>'base_price_cents','')::bigint;
  v_stock := coalesce(nullif(p_payload->>'stock','')::integer,1);
  v_condition := coalesce(nullif(btrim(p_payload->>'condition'),''),'Très bon état');

  IF char_length(v_title) NOT BETWEEN 2 AND 160
    OR char_length(v_description) NOT BETWEEN 2 AND 3000
    OR v_category IS NULL
    OR v_price IS NULL OR v_price <= 0
    OR v_stock < 0 OR v_stock > 1000000
    OR NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.id=v_category)
  THEN
    RAISE EXCEPTION 'Titre, description, catégorie, prix ou stock invalide.' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.products(
    shop_id,category_id,declared_category_id,title,description,condition,status,
    has_variants,base_price_cents,audience,occasions,age_group,kid_gender,plus_size,
    barcode,sell_unit,units_per_pack,max_per_buyer,minimum_order_quantity,
    piece_mode,included_pieces,delivery_scope,delivery_departments,product_type,
    color_label,search_tags,pay_mode,cod_ok,ship_mode,ship_fee_cents,published_at
  )
  VALUES (
    p_shop_id,v_category,v_category,v_title,v_description,v_condition,'draft',
    false,v_price,
    nullif(p_payload->>'audience',''),
    CASE WHEN jsonb_typeof(p_payload->'occasions')='array'
      THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'occasions')) ELSE ARRAY[]::text[] END,
    nullif(p_payload->>'age_group',''),
    nullif(p_payload->>'kid_gender',''),
    coalesce((p_payload->>'plus_size')::boolean,false),
    nullif(btrim(p_payload->>'barcode'),''),
    coalesce(nullif(p_payload->>'sell_unit',''),'piece'),
    nullif(p_payload->>'units_per_pack','')::integer,
    nullif(p_payload->>'max_per_buyer','')::integer,
    coalesce(nullif(p_payload->>'minimum_order_quantity','')::integer,1),
    coalesce(nullif(p_payload->>'piece_mode',''),'single'),
    CASE WHEN jsonb_typeof(p_payload->'included_pieces')='array'
      THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'included_pieces')) ELSE ARRAY[]::text[] END,
    coalesce(nullif(p_payload->>'delivery_scope',''),'all'),
    CASE WHEN jsonb_typeof(p_payload->'delivery_departments')='array'
      THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'delivery_departments')) ELSE ARRAY[]::text[] END,
    coalesce(nullif(p_payload->>'product_type',''),'physical'),
    nullif(btrim(p_payload->>'color_label'),''),
    CASE WHEN jsonb_typeof(p_payload->'search_tags')='array'
      THEN ARRAY(SELECT left(x,48) FROM jsonb_array_elements_text(p_payload->'search_tags') AS t(x) LIMIT 20)
      ELSE ARRAY[left(v_title,48)]::text[] END,
    null,false,null,null,null
  )
  RETURNING id,public_code INTO v_product,v_code;

  UPDATE public.product_variants
  SET price_cents=v_price,stock=v_stock,is_default=true,position=0
  WHERE product_id=v_product AND is_default=true;

  v_result := jsonb_build_object(
    'object','valex.product','product_id',v_product,'product_code',v_code,
    'status','draft','shop_id',p_shop_id,'owner_approval_required',NOT public.owns_shop(p_shop_id),
    'message',CASE WHEN public.owns_shop(p_shop_id)
      THEN 'Brouillon créé. Ajoutez et faites contrôler les photos avant publication.'
      ELSE 'Brouillon créé dans la boutique autorisée. Le propriétaire doit publier la fiche.'
    END
  );

  INSERT INTO private.product_api_idempotency(api_key_id,idempotency_key,request_hash,response_body)
  VALUES (k.id,p_idempotency_key,v_hash,v_result);

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_media_claim(
  p_api_key_id uuid,
  p_product_id uuid,
  p_path text,
  p_mime text,
  p_bytes bigint,
  p_sha256 text DEFAULT NULL,
  p_width integer DEFAULT NULL,
  p_height integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  p public.products;
  v_owner uuid;
  v_asset uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL THEN RAISE EXCEPTION 'Clé API invalide.' USING ERRCODE='42501'; END IF;
  IF NOT (
    ('products:create'=ANY(k.scopes) AND 'media:upload'=ANY(k.scopes))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RAISE EXCEPTION 'Autorisation de téléversement absente.' USING ERRCODE='42501'; END IF;

  v_owner:=k.owner_id;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=v_owner AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Produit introuvable.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Boutique inactive ou non approuvée.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'products.create')) THEN
    RAISE EXCEPTION 'Création de produits non autorisée dans cette boutique.' USING ERRCODE='42501';
  END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'media.manage')) THEN
    RAISE EXCEPTION 'Gestion des photos non autorisée dans cette boutique.' USING ERRCODE='42501';
  END IF;
  IF p.status::text <> 'draft' THEN RAISE EXCEPTION 'Seuls les brouillons peuvent recevoir des photos.'; END IF;
  IF p_path NOT LIKE v_owner::text || '/%' THEN
    RAISE EXCEPTION 'Le chemin doit être dans le dossier privé de l’intégrateur.' USING ERRCODE='22023';
  END IF;

  v_asset := public.storage_claim(
    p.shop_id,p.id,'media-staging',p_path,p_mime,p_bytes,p_sha256,p_width,p_height,NULL
  );
  RETURN v_asset;
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_media_attach(
  p_api_key_id uuid,
  p_asset_id uuid,
  p_product_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  v_owner uuid;
  v_attached uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL THEN RAISE EXCEPTION 'Clé API invalide.' USING ERRCODE='42501'; END IF;
  IF NOT (
    ('products:create'=ANY(k.scopes) AND 'media:upload'=ANY(k.scopes))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RAISE EXCEPTION 'Autorisation de téléversement absente.' USING ERRCODE='42501'; END IF;

  v_owner:=k.owner_id;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=v_owner AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  IF NOT EXISTS (
    SELECT 1 FROM public.products p JOIN public.shops s ON s.id=p.shop_id
    WHERE p.id=p_product_id AND p.status::text='draft'
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Brouillon ou boutique indisponible.' USING ERRCODE='42501'; END IF;
  v_attached := public.storage_attach_product(p_asset_id,p_product_id);
  PERFORM public.storage_set_publish_bucket(p_asset_id,'product-images');
  RETURN v_attached;
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_media_authorize(
  p_api_key_id uuid,
  p_asset_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  a public.media_assets;
  p public.products;
  v_owner uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('products:create'=ANY(k.scopes) AND 'media:upload'=ANY(k.scopes))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RETURN false; END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN RETURN false; END IF;
  SELECT * INTO a FROM public.media_assets WHERE id=p_asset_id;
  IF a.id IS NULL OR a.uploaded_by<>k.owner_id OR a.deleted_at IS NOT NULL
    OR a.kind<>'image'
    OR NOT (
      (a.bucket='media-staging' AND a.status IN ('pending','quarantined'))
      OR (a.bucket='product-images' AND a.status='approved')
    )
  THEN RETURN false; END IF;
  SELECT * INTO p FROM public.products WHERE id=a.product_id AND shop_id=a.shop_id;
  IF p.id IS NULL OR p.status::text<>'draft' OR NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RETURN false; END IF;

  v_owner:=k.owner_id;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  RETURN public.owns_shop(a.shop_id)
    OR (
      private.influencer_shop_has_permission(a.shop_id,'products.create')
      AND private.influencer_shop_has_permission(a.shop_id,'media.manage')
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_publish(
  p_api_key_id uuid,
  p_product_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  p public.products;
  v_owner uuid;
  v_published timestamptz;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT ('products:publish'=ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de publication absente.' USING ERRCODE='42501';
  END IF;

  v_owner:=k.owner_id;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR NOT public.owns_shop(p.shop_id) THEN
    RAISE EXCEPTION 'Seul le propriétaire de la boutique peut publier ce produit.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=v_owner AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Boutique inactive ou non approuvée.' USING ERRCODE='42501'; END IF;
  IF p.status::text<>'draft' THEN RAISE EXCEPTION 'Le produit doit être en brouillon.'; END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.product_images pi
    JOIN public.media_assets m
      ON m.shop_id=p.shop_id AND m.product_id=p.id AND m.storage_path=pi.storage_path
    WHERE pi.product_id=p.id AND m.bucket='product-images'
      AND m.kind='image' AND m.status='approved' AND m.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Ajoutez au moins une photo approuvée avant de publier.' USING ERRCODE='22023';
  END IF;

  UPDATE public.products
  SET status='published',published_at=now()
  WHERE id=p.id AND status='draft'
  RETURNING published_at INTO v_published;

  RETURN jsonb_build_object(
    'object','valex.product','product_id',p.id,'product_code',p.public_code,
    'status','published','published_at',v_published
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_media_release(
  p_api_key_id uuid,
  p_asset_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $api_media_release$
DECLARE
  k private.product_api_keys;
  a public.media_assets;
  v_owner uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('products:create'=ANY(k.scopes) AND 'media:upload'=ANY(k.scopes))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RAISE EXCEPTION 'Clé ou permission invalide.' USING ERRCODE='42501'; END IF;

  SELECT * INTO a FROM public.media_assets WHERE id=p_asset_id FOR UPDATE;
  IF a.id IS NULL OR a.uploaded_by<>k.owner_id THEN
    RAISE EXCEPTION 'Média introuvable ou non autorisé.' USING ERRCODE='42501';
  END IF;

  v_owner:=k.owner_id;
  PERFORM set_config('request.jwt.claim.sub',v_owner::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated')::text,true);

  RETURN public.storage_release(p_asset_id,left(coalesce(p_reason,'Retrait via API VAlex.'),300),'deleted');
END;
$api_media_release$;

CREATE OR REPLACE FUNCTION public.valex_product_api_key_lookup(p_key_hash text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $api_key_lookup$
  SELECT jsonb_build_object(
    'id',k.id,'owner_id',k.owner_id,'key_prefix',k.key_prefix,
    'scopes',k.scopes,'rate_limit_per_minute',k.rate_limit_per_minute,
    'expires_at',k.expires_at,'revoked_at',k.revoked_at
  )
  FROM private.product_api_keys k
  WHERE k.key_hash=p_key_hash AND k.revoked_at IS NULL
    AND (k.expires_at IS NULL OR k.expires_at>now())
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id=k.owner_id AND p.is_blocked=false
    )
  LIMIT 1
$api_key_lookup$;

REVOKE ALL ON FUNCTION public.valex_product_api_product_create(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_claim(uuid,uuid,text,text,bigint,text,integer,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_attach(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_authorize(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_release(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_product_publish(uuid,uuid) FROM PUBLIC,anon,authenticated;

REVOKE ALL ON FUNCTION public.valex_product_api_key_lookup(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.valex_product_api_key_lookup(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_create(uuid,uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_claim(uuid,uuid,text,text,bigint,text,integer,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_attach(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_authorize(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_release(uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_publish(uuid,uuid) TO service_role;
