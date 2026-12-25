-- Expand product API/MCP capabilities while keeping key scopes and live shop permissions separate.
-- A key grants an operation only when the issuing user also retains the matching shop permission.

ALTER TABLE private.product_api_keys
  DROP CONSTRAINT IF EXISTS product_api_keys_scopes_check;
ALTER TABLE private.product_api_keys
  ADD CONSTRAINT product_api_keys_scopes_check CHECK (
    scopes <@ ARRAY[
      'products:read:public',
      'products:read:owned',
      'products:read:delegated',
      'mcp:products:read',
      'products:create',
      'products:update',
      'products:delete',
      'media:upload',
      'media:delete',
      'mcp:products:write',
      'products:publish'
    ]::text[]
  );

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
      'products:read:public','products:read:owned','products:read:delegated','mcp:products:read',
      'products:create','products:update','products:delete',
      'media:upload','media:delete','mcp:products:write','products:publish'
    ]::text[])
    OR NOT (v_scopes && ARRAY[
      'products:read:public','products:read:owned','products:read:delegated','mcp:products:read',
      'products:create','products:update','products:delete',
      'media:upload','media:delete','mcp:products:write','products:publish'
    ]::text[])
    OR ('media:upload' = ANY(v_scopes)
        AND NOT (v_scopes && ARRAY['products:create','products:update','mcp:products:write']::text[]))
    OR ('media:delete' = ANY(v_scopes)
        AND NOT ('products:update' = ANY(v_scopes)))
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
      AND a.permissions && ARRAY[
        'products.read','products.create','products.update',
        'products.delete','media.manage'
      ]::text[]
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
      AND a.permissions && ARRAY[
        'products.read','products.create','products.update',
        'products.delete','media.manage'
      ]::text[]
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




CREATE OR REPLACE FUNCTION public.valex_product_api_shop_list(
  p_api_key_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  v_data jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (k.scopes && ARRAY[
    'products:read:public','products:read:owned','products:read:delegated',
    'mcp:products:read','products:create','products:update','products:delete',
    'media:upload','media:delete','mcp:products:write','products:publish'
  ]::text[]) THEN
    RAISE EXCEPTION 'Autorisation de consultation des boutiques absente.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'shop_id',s.id,
    'name',s.name,
    'slug',s.slug,
    'activity',s.activity,
    'city',s.city,
    'department',s.department,
    'status',s.status::text,
    'is_active',s.is_active,
    'shop_permissions',caps.permissions,
    'capabilities',jsonb_build_object(
      'read_public',caps.can_read_public,
      'read_owned',caps.can_read_owned,
      'read_delegated',caps.can_read_delegated,
      'create',caps.can_create,
      'update',caps.can_update,
      'delete',caps.can_delete,
      'upload_media',caps.can_upload_media,
      'delete_media',caps.can_delete_media,
      'publish',caps.can_publish
    )
  ) ORDER BY s.created_at DESC), '[]'::jsonb)
  INTO v_data
  FROM public.shops s
  CROSS JOIN LATERAL (
    SELECT
      public.owns_shop(s.id) AS is_owner,
      private.influencer_shop_has_permission(s.id,'products.read') AS can_read,
      private.influencer_shop_has_permission(s.id,'products.create') AS can_create,
      private.influencer_shop_has_permission(s.id,'products.update') AS can_update,
      private.influencer_shop_has_permission(s.id,'products.delete') AS can_delete,
      private.influencer_shop_has_permission(s.id,'media.manage') AS can_media_manage
  ) p
  CROSS JOIN LATERAL (
    SELECT
      (p.is_owner AND 'products:read:owned'=ANY(k.scopes)) AS can_read_owned,
      (p.is_owner AND ('products:read:public'=ANY(k.scopes) OR 'mcp:products:read'=ANY(k.scopes))
        AND s.status::text='approved' AND s.is_active=true) AS can_read_public,
      ('products:read:delegated'=ANY(k.scopes) AND p.can_read) AS can_read_delegated,
      ((('products:create'=ANY(k.scopes) OR 'mcp:products:write'=ANY(k.scopes))
        AND (p.is_owner OR p.can_create))) AS can_create,
      ('products:update'=ANY(k.scopes) AND (p.is_owner OR p.can_update)) AS can_update,
      ('products:delete'=ANY(k.scopes) AND (p.is_owner OR p.can_delete)) AS can_delete,
      ((('media:upload'=ANY(k.scopes) AND ('products:create'=ANY(k.scopes) OR 'products:update'=ANY(k.scopes)))
        OR 'mcp:products:write'=ANY(k.scopes))
        AND (p.is_owner OR (p.can_media_manage AND (p.can_create OR p.can_update)))) AS can_upload_media,
      ('media:delete'=ANY(k.scopes) AND (p.is_owner OR (p.can_update AND p.can_media_manage))) AS can_delete_media,
      ('products:publish'=ANY(k.scopes) AND p.is_owner) AS can_publish,
      to_jsonb(array_remove(ARRAY[
        CASE WHEN p.is_owner OR p.can_read THEN 'products.read' END,
        CASE WHEN p.is_owner OR p.can_create THEN 'products.create' END,
        CASE WHEN p.is_owner OR p.can_update THEN 'products.update' END,
        CASE WHEN p.is_owner OR p.can_delete THEN 'products.delete' END,
        CASE WHEN p.is_owner OR p.can_media_manage THEN 'media.manage' END
      ]::text[],NULL)) AS permissions
  ) caps
  WHERE s.is_demo=false
    AND (
      caps.can_read_owned OR caps.can_read_public OR caps.can_read_delegated
      OR caps.can_create OR caps.can_update OR caps.can_delete
      OR caps.can_upload_media OR caps.can_delete_media OR caps.can_publish
    );

  RETURN jsonb_build_object('object','list','data',v_data);
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_list(
  p_api_key_id uuid,
  p_shop_id uuid,
  p_status text DEFAULT NULL,
  p_query text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  v_owner boolean := false;
  v_delegated boolean := false;
  v_public boolean := false;
  v_all boolean := false;
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
  v_query text := nullif(btrim(coalesce(p_query,'')),'');
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (k.scopes && ARRAY[
    'products:read:public','products:read:owned','products:read:delegated','mcp:products:read'
  ]::text[]) THEN
    RAISE EXCEPTION 'Autorisation de lecture du catalogue absente.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;
  IF p_limit IS NULL OR p_limit<1 OR p_limit>100 OR p_offset IS NULL OR p_offset<0 OR p_offset>100000 THEN
    RAISE EXCEPTION 'Pagination invalide.' USING ERRCODE='22023';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('all','draft','published','suspended') THEN
    RAISE EXCEPTION 'Filtre de statut invalide.' USING ERRCODE='22023';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  v_owner := 'products:read:owned'=ANY(k.scopes) AND public.owns_shop(p_shop_id);
  v_delegated := 'products:read:delegated'=ANY(k.scopes)
    AND private.influencer_shop_has_permission(p_shop_id,'products.read');
  v_public := ('products:read:public'=ANY(k.scopes) OR 'mcp:products:read'=ANY(k.scopes))
    AND EXISTS (
      SELECT 1 FROM public.shops s WHERE s.id=p_shop_id
        AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
    );
  IF NOT (v_owner OR v_delegated OR v_public) THEN
    RAISE EXCEPTION 'Cette clé ne peut pas lire le catalogue de cette boutique.' USING ERRCODE='42501';
  END IF;
  v_all := v_owner OR (
    v_delegated AND (
      ('products:create'=ANY(k.scopes) AND private.influencer_shop_has_permission(p_shop_id,'products.create'))
      OR ('products:update'=ANY(k.scopes) AND private.influencer_shop_has_permission(p_shop_id,'products.update'))
      OR ('products:delete'=ANY(k.scopes) AND private.influencer_shop_has_permission(p_shop_id,'products.delete'))
    )
  );

  SELECT count(*) INTO v_total
  FROM public.products p
  WHERE p.shop_id=p_shop_id AND p.is_demo=false
    AND (v_all OR p.status::text='published')
    AND (p_status IS NULL OR p_status='all' OR p.status::text=p_status)
    AND (v_query IS NULL OR p.title ILIKE '%'||v_query||'%' OR coalesce(p.public_code,'') ILIKE '%'||v_query||'%');

  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT p.id AS product_id,p.public_code AS product_code,p.title,p.description,
      p.category_id,p.condition,p.status::text AS status,p.base_price_cents,
      p.compare_at_cents,p.has_variants,p.product_type,p.sell_unit,
      coalesce((SELECT sum(vs.stock) FROM public.product_variants vs WHERE vs.product_id=p.id),0) AS stock,
      p.minimum_order_quantity,p.created_at,p.updated_at,
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'variant_id',v.id,'size',v.size,'color',v.color,
          'price_cents',v.price_cents,'stock',v.stock,'measures',v.measures,
          'is_default',v.is_default,'position',v.position,'color_hex',v.color_hex,
          'lot3_cents',v.lot3_cents,'lot12_cents',v.lot12_cents
        ) ORDER BY v.position,v.id)
        FROM public.product_variants v WHERE v.product_id=p.id
      ),'[]'::jsonb) AS variants
    FROM public.products p
    WHERE p.shop_id=p_shop_id AND p.is_demo=false
      AND (v_all OR p.status::text='published')
      AND (p_status IS NULL OR p_status='all' OR p.status::text=p_status)
      AND (v_query IS NULL OR p.title ILIKE '%'||v_query||'%' OR coalesce(p.public_code,'') ILIKE '%'||v_query||'%')
    ORDER BY p.created_at DESC,p.id
    LIMIT p_limit OFFSET p_offset
  ) x;

  RETURN jsonb_build_object(
    'object','list','data',v_items,
    'pagination',jsonb_build_object('limit',p_limit,'offset',p_offset,'total_count',v_total,
      'has_more',(p_offset+p_limit)<v_total)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_read_authorize(
  p_api_key_id uuid,
  p_shop_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT ('products:read:delegated'=ANY(k.scopes)) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN RETURN false; END IF;
  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);
  RETURN public.owns_shop(p_shop_id) OR private.influencer_shop_has_permission(p_shop_id,'products.read');
END;
$$;

-- Product update is field-allowlisted. Publication state, ownership, shop, identifiers,
-- payments, delivery settlement and seller account data cannot be changed by this route.
CREATE OR REPLACE FUNCTION public.valex_product_api_product_update(
  p_api_key_id uuid,
  p_product_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  p public.products;
  v_category uuid;
  v_price bigint;
  v_stock integer;
  v_updated timestamptz;
  v_allowed text[] := ARRAY[
    'title','description','category_id','base_price_cents','compare_at_cents',
    'stock','condition','audience','occasions','age_group','kid_gender',
    'plus_size','barcode','sell_unit','units_per_pack','minimum_order_quantity',
    'max_per_buyer','piece_mode','included_pieces','delivery_scope',
    'delivery_departments','product_type','color_label','search_tags'
  ]::text[];
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>now())
  FOR UPDATE;
  IF k.id IS NULL OR NOT ('products:update'=ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de modification absente.' USING ERRCODE='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR p_payload='{}'::jsonb
    OR EXISTS (
      SELECT 1 FROM jsonb_object_keys(p_payload) AS x(key)
      WHERE NOT (x.key=ANY(v_allowed))
    )
  THEN RAISE EXCEPTION 'Champs de modification invalides.' USING ERRCODE='22023'; END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR p.is_demo THEN RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'products.update')) THEN
    RAISE EXCEPTION 'Modification non autorisée dans cette boutique.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Boutique inactive ou non approuvée.' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;

  IF p_payload ? 'title' AND char_length(btrim(coalesce(p_payload->>'title',''))) NOT BETWEEN 2 AND 160 THEN
    RAISE EXCEPTION 'Le titre doit contenir entre 2 et 160 caractères.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'description' AND char_length(btrim(coalesce(p_payload->>'description',''))) NOT BETWEEN 2 AND 3000 THEN
    RAISE EXCEPTION 'La description doit contenir entre 2 et 3 000 caractères.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'category_id' THEN
    v_category := nullif(p_payload->>'category_id','')::uuid;
    IF v_category IS NULL OR NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.id=v_category) THEN
      RAISE EXCEPTION 'Catégorie invalide.' USING ERRCODE='22023';
    END IF;
  END IF;
  IF p_payload ? 'base_price_cents' THEN
    v_price := nullif(p_payload->>'base_price_cents','')::bigint;
    IF v_price IS NULL OR v_price<=0 THEN RAISE EXCEPTION 'Prix invalide.' USING ERRCODE='22023'; END IF;
  END IF;
  IF p_payload ? 'compare_at_cents' AND p_payload->>'compare_at_cents' IS NOT NULL
     AND (p_payload->>'compare_at_cents')::bigint<0 THEN
    RAISE EXCEPTION 'Prix de comparaison invalide.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'stock' THEN
    v_stock := nullif(p_payload->>'stock','')::integer;
    IF v_stock IS NULL OR v_stock<0 OR v_stock>1000000 THEN
      RAISE EXCEPTION 'Stock invalide.' USING ERRCODE='22023';
    END IF;
  END IF;
  IF p_payload ? 'minimum_order_quantity'
     AND coalesce(nullif(p_payload->>'minimum_order_quantity','')::integer,0)<1 THEN
    RAISE EXCEPTION 'La quantité minimale doit être positive.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'plus_size' AND jsonb_typeof(p_payload->'plus_size')<>'boolean' THEN
    RAISE EXCEPTION 'Valeur plus_size invalide.' USING ERRCODE='22023';
  END IF;
  IF (p_payload ? 'occasions' AND jsonb_typeof(p_payload->'occasions')<>'array')
    OR (p_payload ? 'included_pieces' AND jsonb_typeof(p_payload->'included_pieces')<>'array')
    OR (p_payload ? 'delivery_departments' AND jsonb_typeof(p_payload->'delivery_departments')<>'array')
    OR (p_payload ? 'search_tags' AND jsonb_typeof(p_payload->'search_tags')<>'array') THEN
    RAISE EXCEPTION 'Les listes doivent être envoyées sous forme de tableaux.' USING ERRCODE='22023';
  END IF;
  IF p.has_variants AND (p_payload ? 'base_price_cents' OR p_payload ? 'stock') THEN
    RAISE EXCEPTION 'Ce produit possède des variantes. Modifiez chaque variante séparément depuis VAlex.' USING ERRCODE='22023';
  END IF;

  UPDATE public.products SET
    title=CASE WHEN p_payload ? 'title' THEN btrim(p_payload->>'title') ELSE title END,
    description=CASE WHEN p_payload ? 'description' THEN btrim(p_payload->>'description') ELSE description END,
    category_id=CASE WHEN p_payload ? 'category_id' THEN v_category ELSE category_id END,
    declared_category_id=CASE WHEN p_payload ? 'category_id' THEN v_category ELSE declared_category_id END,
    base_price_cents=CASE WHEN p_payload ? 'base_price_cents' THEN v_price ELSE base_price_cents END,
    compare_at_cents=CASE WHEN p_payload ? 'compare_at_cents' THEN nullif(p_payload->>'compare_at_cents','')::bigint ELSE compare_at_cents END,
    condition=CASE WHEN p_payload ? 'condition' THEN coalesce(nullif(btrim(p_payload->>'condition'),''),condition) ELSE condition END,
    audience=CASE WHEN p_payload ? 'audience' THEN nullif(btrim(p_payload->>'audience'),'') ELSE audience END,
    occasions=CASE WHEN p_payload ? 'occasions' THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'occasions')) ELSE occasions END,
    age_group=CASE WHEN p_payload ? 'age_group' THEN nullif(btrim(p_payload->>'age_group'),'') ELSE age_group END,
    kid_gender=CASE WHEN p_payload ? 'kid_gender' THEN nullif(btrim(p_payload->>'kid_gender'),'') ELSE kid_gender END,
    plus_size=CASE WHEN p_payload ? 'plus_size' THEN (p_payload->>'plus_size')::boolean ELSE plus_size END,
    barcode=CASE WHEN p_payload ? 'barcode' THEN nullif(btrim(p_payload->>'barcode'),'') ELSE barcode END,
    sell_unit=CASE WHEN p_payload ? 'sell_unit' THEN coalesce(nullif(btrim(p_payload->>'sell_unit'),''),sell_unit) ELSE sell_unit END,
    units_per_pack=CASE WHEN p_payload ? 'units_per_pack' THEN nullif(p_payload->>'units_per_pack','')::integer ELSE units_per_pack END,
    max_per_buyer=CASE WHEN p_payload ? 'max_per_buyer' THEN nullif(p_payload->>'max_per_buyer','')::integer ELSE max_per_buyer END,
    minimum_order_quantity=CASE WHEN p_payload ? 'minimum_order_quantity' THEN (p_payload->>'minimum_order_quantity')::integer ELSE minimum_order_quantity END,
    piece_mode=CASE WHEN p_payload ? 'piece_mode' THEN coalesce(nullif(p_payload->>'piece_mode',''),piece_mode) ELSE piece_mode END,
    included_pieces=CASE WHEN p_payload ? 'included_pieces' THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'included_pieces')) ELSE included_pieces END,
    delivery_scope=CASE WHEN p_payload ? 'delivery_scope' THEN coalesce(nullif(p_payload->>'delivery_scope',''),delivery_scope) ELSE delivery_scope END,
    delivery_departments=CASE WHEN p_payload ? 'delivery_departments' THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'delivery_departments')) ELSE delivery_departments END,
    product_type=CASE WHEN p_payload ? 'product_type' THEN coalesce(nullif(p_payload->>'product_type',''),product_type) ELSE product_type END,
    color_label=CASE WHEN p_payload ? 'color_label' THEN nullif(btrim(p_payload->>'color_label'),'') ELSE color_label END,
    search_tags=CASE WHEN p_payload ? 'search_tags' THEN ARRAY(SELECT left(x,48) FROM jsonb_array_elements_text(p_payload->'search_tags') AS t(x) LIMIT 20) ELSE search_tags END,
    updated_at=now()
  WHERE id=p.id
  RETURNING updated_at INTO v_updated;

  IF NOT p.has_variants AND (p_payload ? 'base_price_cents' OR p_payload ? 'stock') THEN
    UPDATE public.product_variants SET
      price_cents=CASE WHEN p_payload ? 'base_price_cents' THEN v_price ELSE price_cents END,
      stock=CASE WHEN p_payload ? 'stock' THEN v_stock ELSE stock END
    WHERE product_id=p.id AND is_default=true;
  END IF;

  RETURN jsonb_build_object(
    'object','valex.product','product_id',p.id,'product_code',p.public_code,
    'status',p.status,'updated_at',v_updated,'updated',ARRAY(SELECT jsonb_object_keys(p_payload))
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.valex_product_api_variant_update(
  p_api_key_id uuid,
  p_product_id uuid,
  p_variant_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  p public.products;
  v public.product_variants;
  v_allowed text[] := ARRAY[
    'size','color','price_cents','stock','measures','color_hex',
    'lot3_cents','lot12_cents'
  ]::text[];
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at>now())
  FOR UPDATE;
  IF k.id IS NULL OR NOT ('products:update'=ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de modification absente.' USING ERRCODE='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object'
    OR p_payload='{}'::jsonb
    OR EXISTS (
      SELECT 1 FROM jsonb_object_keys(p_payload) AS x(key)
      WHERE NOT (x.key=ANY(v_allowed))
    )
  THEN RAISE EXCEPTION 'Champs de variante invalides.' USING ERRCODE='22023'; END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR p.is_demo OR NOT p.has_variants THEN
    RAISE EXCEPTION 'Produit avec variantes introuvable.' USING ERRCODE='42501';
  END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'products.update')) THEN
    RAISE EXCEPTION 'Modification non autorisée dans cette boutique.' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Boutique inactive ou non approuvée.' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v FROM public.product_variants
  WHERE id=p_variant_id AND product_id=p.id FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Variante introuvable.' USING ERRCODE='P0002'; END IF;

  IF p_payload ? 'price_cents' AND coalesce(nullif(p_payload->>'price_cents','')::bigint,0)<=0 THEN
    RAISE EXCEPTION 'Le prix de la variante doit être positif.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'stock' AND (coalesce(nullif(p_payload->>'stock','')::integer,-1)<0
    OR (p_payload->>'stock')::integer>1000000) THEN
    RAISE EXCEPTION 'Stock de variante invalide.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'measures' AND jsonb_typeof(p_payload->'measures')<>'object' THEN
    RAISE EXCEPTION 'Les mesures doivent être un objet JSON.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'color_hex' AND p_payload->>'color_hex' IS NOT NULL
    AND (p_payload->>'color_hex') !~ '^#[0-9A-Fa-f]{6}$' THEN
    RAISE EXCEPTION 'Code couleur invalide.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'lot3_cents' AND p_payload->>'lot3_cents' IS NOT NULL
    AND (p_payload->>'lot3_cents')::bigint<=0 THEN
    RAISE EXCEPTION 'Prix lot 3 invalide.' USING ERRCODE='22023';
  END IF;
  IF p_payload ? 'lot12_cents' AND p_payload->>'lot12_cents' IS NOT NULL
    AND (p_payload->>'lot12_cents')::bigint<=0 THEN
    RAISE EXCEPTION 'Prix lot 12 invalide.' USING ERRCODE='22023';
  END IF;

  UPDATE public.product_variants SET
    size=CASE WHEN p_payload ? 'size' THEN nullif(btrim(p_payload->>'size'),'') ELSE size END,
    color=CASE WHEN p_payload ? 'color' THEN nullif(btrim(p_payload->>'color'),'') ELSE color END,
    price_cents=CASE WHEN p_payload ? 'price_cents' THEN (p_payload->>'price_cents')::bigint ELSE price_cents END,
    stock=CASE WHEN p_payload ? 'stock' THEN (p_payload->>'stock')::integer ELSE stock END,
    measures=CASE WHEN p_payload ? 'measures' THEN p_payload->'measures' ELSE measures END,
    color_hex=CASE WHEN p_payload ? 'color_hex' THEN nullif(p_payload->>'color_hex','') ELSE color_hex END,
    lot3_cents=CASE WHEN p_payload ? 'lot3_cents' THEN nullif(p_payload->>'lot3_cents','')::bigint ELSE lot3_cents END,
    lot12_cents=CASE WHEN p_payload ? 'lot12_cents' THEN nullif(p_payload->>'lot12_cents','')::bigint ELSE lot12_cents END
  WHERE id=v.id;

  IF v.is_default AND p_payload ? 'price_cents' THEN
    UPDATE public.products SET base_price_cents=(p_payload->>'price_cents')::bigint,updated_at=now()
    WHERE id=p.id;
  END IF;

  SELECT * INTO v FROM public.product_variants WHERE id=v.id;
  RETURN jsonb_build_object(
    'object','valex.product_variant','product_id',p.id,'variant_id',v.id,
    'size',v.size,'color',v.color,'price_cents',v.price_cents,'stock',v.stock,
    'measures',v.measures,'color_hex',v.color_hex,'lot3_cents',v.lot3_cents,
    'lot12_cents',v.lot12_cents,'updated',ARRAY(SELECT jsonb_object_keys(p_payload))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_product_delete(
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
  m record;
  v_media jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT ('products:delete'=ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de suppression absente.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR p.is_demo THEN RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'products.delete')) THEN
    RAISE EXCEPTION 'Suppression non autorisée dans cette boutique.' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN
    RAISE EXCEPTION 'Compte bloqué.' USING ERRCODE='42501';
  END IF;

  FOR m IN
    SELECT id,shop_id,bucket,storage_path,bytes,kind,created_at
    FROM public.media_assets
    WHERE product_id=p.id AND bucket IN ('product-images','media-staging')
      AND kind='image' AND deleted_at IS NULL AND status NOT IN ('deleted','rejected')
    FOR UPDATE
  LOOP
    v_media := v_media || jsonb_build_array(jsonb_build_object(
      'bucket',m.bucket,'path',m.storage_path
    ));
    UPDATE public.media_assets
    SET status='deleted',deleted_at=now(),review_note='Produit supprimé via une clé API VAlex.'
    WHERE id=m.id;
    UPDATE public.storage_usage
    SET images_count=greatest(images_count-CASE WHEN m.kind='image' THEN 1 ELSE 0 END,0),
        bytes_used=greatest(bytes_used-m.bytes,0),updated_at=now()
    WHERE shop_id=m.shop_id AND media_date=m.created_at::date;
  END LOOP;

  DELETE FROM public.products WHERE id=p.id;
  RETURN jsonb_build_object(
    'object','valex.product','product_id',p.id,'product_code',p.public_code,
    'deleted',true,'media',v_media
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.valex_product_api_media_delete(
  p_api_key_id uuid,
  p_product_id uuid,
  p_image_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
DECLARE
  k private.product_api_keys;
  p public.products;
  pi public.product_images;
  m public.media_assets;
  v_remaining integer := 0;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT ('media:delete'=ANY(k.scopes)) THEN
    RAISE EXCEPTION 'Autorisation de suppression des photos absente.' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  SELECT * INTO p FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF p.id IS NULL OR p.is_demo THEN RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR (
    private.influencer_shop_has_permission(p.shop_id,'products.update')
    AND private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )) THEN
    RAISE EXCEPTION 'La modification du produit et la gestion des photos ne sont pas autorisées dans cette boutique.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO pi FROM public.product_images WHERE id=p_image_id AND product_id=p.id FOR UPDATE;
  IF pi.id IS NULL THEN RAISE EXCEPTION 'Photo introuvable.' USING ERRCODE='P0002'; END IF;
  SELECT * INTO m FROM public.media_assets
  WHERE product_id=p.id AND storage_path=pi.storage_path
    AND bucket='product-images' AND kind='image' AND status='approved' AND deleted_at IS NULL
  FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'Photo approuvée introuvable.' USING ERRCODE='P0002'; END IF;

  IF p.status::text='published' THEN
    SELECT count(*) INTO v_remaining
    FROM public.product_images pi2
    JOIN public.media_assets m2 ON m2.product_id=p.id AND m2.storage_path=pi2.storage_path
    WHERE pi2.product_id=p.id AND pi2.id<>pi.id
      AND m2.bucket='product-images' AND m2.kind='image'
      AND m2.status='approved' AND m2.deleted_at IS NULL;
    IF v_remaining<1 THEN
      RAISE EXCEPTION 'Ajoutez et faites approuver une autre photo avant de supprimer la dernière image du produit publié.' USING ERRCODE='22023';
    END IF;
  END IF;

  DELETE FROM public.product_images WHERE id=pi.id;
  IF pi.is_primary THEN
    UPDATE public.product_images SET is_primary=true
    WHERE id=(
      SELECT id FROM public.product_images
      WHERE product_id=p.id ORDER BY position ASC LIMIT 1
    );
  END IF;
  UPDATE public.media_assets
  SET status='deleted',deleted_at=now(),review_note='Photo supprimée via une clé API VAlex.'
  WHERE id=m.id;
  UPDATE public.storage_usage
  SET images_count=greatest(images_count-1,0),
      bytes_used=greatest(bytes_used-m.bytes,0),updated_at=now()
  WHERE shop_id=m.shop_id AND media_date=m.created_at::date;

  RETURN jsonb_build_object(
    'object','valex.product_image','product_id',p.id,'image_id',pi.id,
    'deleted',true,'bucket',m.bucket,'path',m.storage_path
  );
END;
$$;

-- Existing API media functions now accept create OR update grants, while still requiring
-- media.manage for delegated users. New uploads remain private until automatic moderation approves.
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
  v_scope_ok boolean;
  v_shop_ok boolean;
  v_asset uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('media:upload'=ANY(k.scopes) AND (('products:create'=ANY(k.scopes)) OR ('products:update'=ANY(k.scopes))))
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
  IF p.id IS NULL OR p.is_demo THEN RAISE EXCEPTION 'Produit introuvable.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Boutique inactive ou non approuvée.' USING ERRCODE='42501'; END IF;

  v_scope_ok := ('products:update'=ANY(k.scopes) AND p.status::text IN ('draft','published'))
    OR ('products:create'=ANY(k.scopes) AND p.status::text='draft')
    OR ('mcp:products:write'=ANY(k.scopes) AND p.status::text='draft');
  IF NOT v_scope_ok THEN RAISE EXCEPTION 'Cette clé ne peut pas modifier les photos de ce produit.' USING ERRCODE='42501'; END IF;

  v_shop_ok := public.owns_shop(p.shop_id)
    OR (p.status::text='draft' AND private.influencer_shop_has_permission(p.shop_id,'products.create'))
    OR private.influencer_shop_has_permission(p.shop_id,'products.update');
  IF NOT v_shop_ok THEN RAISE EXCEPTION 'Modification du produit non autorisée.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'media.manage')) THEN
    RAISE EXCEPTION 'Gestion des photos non autorisée.' USING ERRCODE='42501';
  END IF;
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
  p public.products;
  v_owner uuid;
  v_attached uuid;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('media:upload'=ANY(k.scopes) AND ('products:create'=ANY(k.scopes) OR 'products:update'=ANY(k.scopes)))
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
  IF p.id IS NULL OR p.is_demo OR NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RAISE EXCEPTION 'Produit ou boutique indisponible.' USING ERRCODE='42501'; END IF;
  IF NOT (
    public.owns_shop(p.shop_id)
    OR (p.status::text='draft' AND private.influencer_shop_has_permission(p.shop_id,'products.create'))
    OR private.influencer_shop_has_permission(p.shop_id,'products.update')
  ) THEN RAISE EXCEPTION 'Modification du produit non autorisée.' USING ERRCODE='42501'; END IF;
  IF NOT (public.owns_shop(p.shop_id) OR private.influencer_shop_has_permission(p.shop_id,'media.manage')) THEN
    RAISE EXCEPTION 'Gestion des photos non autorisée.' USING ERRCODE='42501';
  END IF;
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
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('media:upload'=ANY(k.scopes) AND ('products:create'=ANY(k.scopes) OR 'products:update'=ANY(k.scopes)))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id=k.owner_id AND is_blocked=true) THEN RETURN false; END IF;

  SELECT * INTO a FROM public.media_assets WHERE id=p_asset_id;
  IF a.id IS NULL OR a.uploaded_by<>k.owner_id OR a.deleted_at IS NOT NULL
    OR a.kind<>'image' OR a.bucket<>'media-staging' OR a.status NOT IN ('pending','quarantined')
  THEN RETURN false; END IF;
  SELECT * INTO p FROM public.products WHERE id=a.product_id AND shop_id=a.shop_id;
  IF p.id IS NULL OR p.is_demo OR p.status::text NOT IN ('draft','published') OR NOT EXISTS (
    SELECT 1 FROM public.shops s WHERE s.id=p.shop_id
      AND s.status::text='approved' AND s.is_active=true AND s.is_demo=false
  ) THEN RETURN false; END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);

  RETURN public.owns_shop(a.shop_id)
    OR (
      private.influencer_shop_has_permission(a.shop_id,'media.manage')
      AND (
        (p.status::text='draft' AND private.influencer_shop_has_permission(a.shop_id,'products.create'))
        OR private.influencer_shop_has_permission(a.shop_id,'products.update')
      )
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
AS $$
DECLARE
  k private.product_api_keys;
  a public.media_assets;
BEGIN
  SELECT * INTO k FROM private.product_api_keys
  WHERE id=p_api_key_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now());
  IF k.id IS NULL OR NOT (
    ('media:upload'=ANY(k.scopes) AND ('products:create'=ANY(k.scopes) OR 'products:update'=ANY(k.scopes)))
    OR 'mcp:products:write'=ANY(k.scopes)
  ) THEN RAISE EXCEPTION 'Clé ou permission invalide.' USING ERRCODE='42501'; END IF;
  SELECT * INTO a FROM public.media_assets WHERE id=p_asset_id FOR UPDATE;
  IF a.id IS NULL OR a.uploaded_by<>k.owner_id THEN RAISE EXCEPTION 'Média introuvable ou non autorisé.' USING ERRCODE='42501'; END IF;

  PERFORM set_config('request.jwt.claim.sub',k.owner_id::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',k.owner_id,'role','authenticated')::text,true);
  RETURN public.storage_release(p_asset_id,p_reason,'deleted');
END;
$$;

REVOKE ALL ON FUNCTION public.valex_product_api_shop_list(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_product_list(uuid,uuid,text,text,integer,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_product_read_authorize(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_product_update(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_variant_update(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_product_delete(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_delete(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_claim(uuid,uuid,text,text,bigint,text,integer,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_attach(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_authorize(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_media_release(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.valex_product_api_key_create(uuid,text,text,text,text[],timestamptz) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.valex_product_api_shop_list(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_list(uuid,uuid,text,text,integer,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_read_authorize(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_update(uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_variant_update(uuid,uuid,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_product_delete(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_delete(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_claim(uuid,uuid,text,text,bigint,text,integer,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_attach(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_authorize(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_media_release(uuid,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.valex_product_api_key_create(uuid,text,text,text,text[],timestamptz) TO service_role;
