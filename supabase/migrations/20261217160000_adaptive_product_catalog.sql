BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT 'physical',
  ADD COLUMN IF NOT EXISTS service_duration_minutes integer,
  ADD COLUMN IF NOT EXISTS service_delivery_mode text,
  ADD COLUMN IF NOT EXISTS service_requires_appointment boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS digital_kind text NOT NULL DEFAULT 'file',
  ADD COLUMN IF NOT EXISTS book_author text,
  ADD COLUMN IF NOT EXISTS book_publisher text,
  ADD COLUMN IF NOT EXISTS book_isbn text,
  ADD COLUMN IF NOT EXISTS book_language text,
  ADD COLUMN IF NOT EXISTS book_pages integer,
  ADD COLUMN IF NOT EXISTS book_format text,
  ADD COLUMN IF NOT EXISTS course_instructor text,
  ADD COLUMN IF NOT EXISTS course_level text,
  ADD COLUMN IF NOT EXISTS course_format text,
  ADD COLUMN IF NOT EXISTS course_duration_hours integer,
  ADD COLUMN IF NOT EXISTS course_outline jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Snapshot du type au moment de la vente pour garder un accès fiable dans l'historique.
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT 'physical',
  ADD COLUMN IF NOT EXISTS digital_kind text NOT NULL DEFAULT 'file',
  ADD COLUMN IF NOT EXISTS course_instructor text,
  ADD COLUMN IF NOT EXISTS course_outline jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $catalog$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='order_items_product_type_check') THEN
    ALTER TABLE public.order_items ADD CONSTRAINT order_items_product_type_check
      CHECK (product_type IN ('physical','digital'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='order_items_digital_kind_check') THEN
    ALTER TABLE public.order_items ADD CONSTRAINT order_items_digital_kind_check
      CHECK (digital_kind IN ('ebook','course','file'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='order_items_course_outline_array_check') THEN
    ALTER TABLE public.order_items ADD CONSTRAINT order_items_course_outline_array_check
      CHECK (jsonb_typeof(course_outline)='array');
  END IF;
END $catalog$;

DO $catalog$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_product_type_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_product_type_check
      CHECK (product_type IN ('physical','digital','service'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_service_duration_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_service_duration_check
      CHECK (service_duration_minutes IS NULL OR service_duration_minutes BETWEEN 15 AND 1440);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_service_mode_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_service_mode_check
      CHECK (service_delivery_mode IS NULL OR service_delivery_mode IN ('online','seller_location','customer_location'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_digital_kind_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_digital_kind_check
      CHECK (digital_kind IN ('ebook','course','file'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_book_pages_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_book_pages_check
      CHECK (book_pages IS NULL OR book_pages BETWEEN 1 AND 10000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_book_format_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_book_format_check
      CHECK (book_format IS NULL OR book_format IN ('paperback','hardcover','spiral','pdf','epub'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_course_level_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_course_level_check
      CHECK (course_level IS NULL OR course_level IN ('beginner','intermediate','advanced','all'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_course_format_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_course_format_check
      CHECK (course_format IS NULL OR course_format IN ('self_paced','live','hybrid'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_course_duration_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_course_duration_check
      CHECK (course_duration_hours IS NULL OR course_duration_hours BETWEEN 1 AND 1000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='products_course_outline_array_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_course_outline_array_check
      CHECK (jsonb_typeof(course_outline)='array');
  END IF;
END $catalog$;

CREATE TABLE IF NOT EXISTS public.product_digital_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id),
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 180),
  mime_type text NOT NULL,
  bytes bigint NOT NULL CHECK (bytes BETWEEN 1 AND 104857600),
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_digital_assets_product_idx
  ON public.product_digital_assets(product_id,position) WHERE is_active;
ALTER TABLE public.product_digital_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_digital_assets_authorized_read ON public.product_digital_assets;
CREATE POLICY product_digital_assets_authorized_read
ON public.product_digital_assets FOR SELECT TO authenticated
USING (
  public.owns_product(product_id)
  OR public.is_admin()
  OR EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id=product_digital_assets.product_id
      AND private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
  OR EXISTS (
    SELECT 1 FROM public.order_items oi
    JOIN public.orders o ON o.id=oi.order_id
    WHERE oi.product_id=product_digital_assets.product_id
      AND oi.product_type='digital'
      AND o.buyer_id=(SELECT auth.uid())
      AND o.payment_status IN ('received','paid')
      AND o.fulfillment_state NOT IN ('refund_pending','refunded','cancelled','expired')
  )
);

DROP POLICY IF EXISTS product_digital_assets_owner_insert ON public.product_digital_assets;
CREATE POLICY product_digital_assets_owner_insert
ON public.product_digital_assets FOR INSERT TO authenticated
WITH CHECK (
  uploaded_by=(SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id=product_id AND p.product_type='digital'
      AND (
        public.owns_product(p.id) OR public.is_admin()
        OR private.influencer_shop_has_permission(p.shop_id,'media.manage')
      )
  )
);

DROP POLICY IF EXISTS product_digital_assets_owner_update ON public.product_digital_assets;
CREATE POLICY product_digital_assets_owner_update
ON public.product_digital_assets FOR UPDATE TO authenticated
USING (
  public.owns_product(product_id) OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.products p WHERE p.id=product_id AND private.influencer_shop_has_permission(p.shop_id,'media.manage'))
)
WITH CHECK (
  public.owns_product(product_id) OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.products p WHERE p.id=product_id AND private.influencer_shop_has_permission(p.shop_id,'media.manage'))
);

DROP POLICY IF EXISTS product_digital_assets_owner_delete ON public.product_digital_assets;
CREATE POLICY product_digital_assets_owner_delete
ON public.product_digital_assets FOR DELETE TO authenticated
USING (
  public.owns_product(product_id) OR public.is_admin()
  OR EXISTS (SELECT 1 FROM public.products p WHERE p.id=product_id AND private.influencer_shop_has_permission(p.shop_id,'media.manage'))
);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.product_digital_assets TO authenticated;

-- Une fiche numérique publiée doit toujours conserver au moins un fichier actif.
-- Le formulaire téléverse les remplacements avant de retirer les anciens fichiers.
CREATE OR REPLACE FUNCTION public.guard_last_published_digital_asset()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','pg_temp'
AS $guard_asset$
DECLARE
  v_product_id uuid;
  v_is_active boolean;
BEGIN
  IF TG_OP='DELETE' THEN
    v_product_id:=OLD.product_id;
    v_is_active:=OLD.is_active;
  ELSE
    IF NOT OLD.is_active OR NEW.is_active THEN
      RETURN NEW;
    END IF;
    v_product_id:=OLD.product_id;
    v_is_active:=OLD.is_active;
  END IF;

  IF v_is_active AND EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON o.id=oi.order_id
    WHERE oi.product_id=v_product_id AND oi.product_type='digital'
      AND o.payment_status IN ('received','paid')
      AND coalesce(o.fulfillment_state,'') NOT IN ('refund_pending','refunded','cancelled','expired')
  ) THEN
    RAISE EXCEPTION 'Ce fichier a déjà été acheté. Il ne peut pas être retiré des commandes existantes.';
  END IF;

  IF v_is_active
     AND EXISTS (
       SELECT 1 FROM public.products p
       WHERE p.id=v_product_id AND p.status='published' AND p.product_type='digital'
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.product_digital_assets a
       WHERE a.product_id=v_product_id AND a.is_active AND a.id<>OLD.id
     ) THEN
    RAISE EXCEPTION 'Une fiche numérique publiée doit conserver au moins un fichier actif.';
  END IF;

  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$guard_asset$;

DROP TRIGGER IF EXISTS product_digital_assets_keep_published_file_delete ON public.product_digital_assets;
CREATE TRIGGER product_digital_assets_keep_published_file_delete
BEFORE DELETE ON public.product_digital_assets
FOR EACH ROW EXECUTE FUNCTION public.guard_last_published_digital_asset();

DROP TRIGGER IF EXISTS product_digital_assets_keep_published_file_deactivate ON public.product_digital_assets;
CREATE TRIGGER product_digital_assets_keep_published_file_deactivate
BEFORE UPDATE OF is_active ON public.product_digital_assets
FOR EACH ROW EXECUTE FUNCTION public.guard_last_published_digital_asset();

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES (
  'digital-deliveries','digital-deliveries',false,104857600,
  ARRAY[
    'application/pdf','application/epub+zip','application/zip','application/x-zip-compressed',
    'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain','audio/mpeg','audio/mp4','audio/wav','video/mp4','video/webm',
    'image/jpeg','image/png','image/webp'
  ]::text[]
)
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS digital_deliveries_owner_insert ON storage.objects;
CREATE POLICY digital_deliveries_owner_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='digital-deliveries'
  AND split_part(name,'/',1)=(SELECT auth.uid())::text
  AND split_part(name,'/',2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND EXISTS (
    SELECT 1 FROM public.product_digital_assets a
    JOIN public.products p ON p.id=a.product_id
    WHERE a.storage_path=name AND a.uploaded_by=(SELECT auth.uid())
      AND a.is_active AND p.product_type='digital'
      AND (
        public.owns_product(p.id) OR public.is_admin()
        OR private.influencer_shop_has_permission(p.shop_id,'media.manage')
      )
  )
);

DROP POLICY IF EXISTS digital_deliveries_authorized_read ON storage.objects;
CREATE POLICY digital_deliveries_authorized_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id='digital-deliveries'
  AND EXISTS (
    SELECT 1 FROM public.product_digital_assets a
    WHERE a.storage_path=name AND a.is_active
      AND (
        public.owns_product(a.product_id) OR public.is_admin()
        OR EXISTS (
          SELECT 1 FROM public.products p
          WHERE p.id=a.product_id
            AND private.influencer_shop_has_permission(p.shop_id,'media.manage')
        )
        OR EXISTS (
          SELECT 1 FROM public.order_items oi
          JOIN public.orders o ON o.id=oi.order_id
          WHERE oi.product_id=a.product_id AND oi.product_type='digital'
            AND o.buyer_id=(SELECT auth.uid())
            AND o.payment_status IN ('received','paid')
            AND o.fulfillment_state NOT IN ('refund_pending','refunded','cancelled','expired')
        )
      )
  )
);

DROP POLICY IF EXISTS digital_deliveries_owner_delete ON storage.objects;
CREATE POLICY digital_deliveries_owner_delete
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='digital-deliveries'
  AND split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
);

-- Une fiche numérique achetée peut être masquée, mais pas effacée :
-- les commandes historiques et leurs fichiers doivent rester accessibles.
CREATE OR REPLACE FUNCTION public.guard_digital_product_delete_with_orders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private','pg_temp'
AS $delete_digital_product$
BEGIN
  IF OLD.product_type='digital' AND EXISTS (
    SELECT 1
    FROM public.order_items oi
    JOIN public.orders o ON o.id=oi.order_id
    WHERE oi.product_id=OLD.id AND oi.product_type='digital'
      AND coalesce(o.fulfillment_state,'') NOT IN ('cancelled','expired','refunded')
  ) THEN
    RAISE EXCEPTION 'Cette fiche a déjà généré une commande numérique. Mettez-la en brouillon au lieu de la supprimer pour préserver les accès des acheteurs.';
  END IF;
  RETURN OLD;
END
$delete_digital_product$;

DROP TRIGGER IF EXISTS products_guard_digital_delete_with_orders ON public.products;
CREATE TRIGGER products_guard_digital_delete_with_orders
BEFORE DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.guard_digital_product_delete_with_orders();

CREATE OR REPLACE FUNCTION public.guard_product_type_publish()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF NEW.status='published' AND NEW.product_type IN ('digital','service') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id
        AND (c.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END
          OR root.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END)
    ) THEN
      RAISE EXCEPTION 'La catégorie choisie ne correspond pas au type de fiche (%).', NEW.product_type;
    END IF;
  ELSIF NEW.status='published' AND NEW.product_type='physical' AND EXISTS (
    SELECT 1
    FROM public.categories c
    LEFT JOIN public.categories root ON root.id=c.parent_id
    WHERE c.id=NEW.category_id AND (c.slug IN ('numerique','services') OR root.slug IN ('numerique','services'))
  ) THEN
    RAISE EXCEPTION 'Un produit physique doit être placé dans un rayon physique.';
  END IF;

  IF NEW.status='published' AND NEW.product_type='digital' THEN
    IF NEW.digital_kind='ebook' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-livres' OR root.slug='numerique' AND c.slug='numerique-livres')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des e-books et livres numériques.';
    END IF;
    IF NEW.digital_kind='course' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-formations' OR root.slug='numerique' AND c.slug='numerique-formations')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des cours et formations.';
    END IF;
    IF NEW.digital_kind='course' AND (
      nullif(trim(NEW.course_instructor),'') IS NULL
      OR NEW.course_format IS NULL
      OR jsonb_array_length(NEW.course_outline)=0
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.course_outline) m
        WHERE jsonb_typeof(m->'lessons')='array'
          AND jsonb_array_length(m->'lessons')>0
      )
    ) THEN
      RAISE EXCEPTION 'Ajoutez un formateur, le format et au moins un module avec une leçon.';
    END IF;
  END IF;
  IF NEW.status='published' AND NEW.product_type='digital'
     AND NOT EXISTS (SELECT 1 FROM public.product_digital_assets a WHERE a.product_id=NEW.id AND a.is_active) THEN
    RAISE EXCEPTION 'Ajoutez au moins un fichier numérique avant la publication.';
  END IF;
  IF NEW.status='published' AND NEW.product_type='service'
     AND (NEW.service_duration_minutes IS NULL OR NEW.service_duration_minutes NOT BETWEEN 15 AND 1440
       OR NEW.service_delivery_mode IS NULL) THEN
    RAISE EXCEPTION 'Indiquez la durée et le mode de réalisation du service.';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS products_guard_product_type_publish ON public.products;
CREATE TRIGGER products_guard_product_type_publish
BEFORE INSERT OR UPDATE OF status,product_type,service_duration_minutes,service_delivery_mode
ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_product_type_publish();

CREATE OR REPLACE FUNCTION public.place_order(p_shop uuid, p_items jsonb, p_address uuid, p_payment text, p_payment_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_pickup boolean DEFAULT false)
 RETURNS TABLE(order_id uuid, order_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid(); it jsonb; v record; d record; pay record;
  nm text; ph text; dep text; cty text; lmk text; q int; lt bigint;
  sub bigint := 0; ship bigint := 0; n_def boolean; n_max bigint; oid uuid; onum text; n int := 0;
  n_bought bigint := 0;
  has_physical boolean := false; has_digital boolean := false; has_service boolean := false;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  if exists(select 1 from profiles where id = me and is_blocked) then raise exception 'Ce compte est bloqué.'; end if;
  if not exists(select 1 from public.profiles where id=me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour passer une commande.';
  end if;
  if not public.shop_is_public(p_shop) then raise exception 'Cette boutique n''accepte pas de commande pour le moment.'; end if;
  if exists(select 1 from shops where id = p_shop and owner_id = me) then raise exception 'Vous ne pouvez pas commander dans votre propre boutique.'; end if;
  if p_payment not in ('cash','moncash','natcash','online') then raise exception 'Mode de paiement inconnu.'; end if;
  select
    coalesce(bool_or(pr.product_type='physical'),false),
    coalesce(bool_or(pr.product_type='digital'),false),
    coalesce(bool_or(pr.product_type='service'),false)
  into has_physical,has_digital,has_service
  from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e
  join public.product_variants pv on pv.id=(e->>'variant_id')::uuid
  join public.products pr on pr.id=pv.product_id
  where pr.shop_id=p_shop;
  if has_service then raise exception 'Les services se réservent directement auprès de la boutique.'; end if;
  if has_digital and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
  if p_payment = 'online' and coalesce((select value from app_settings where key='online_pay'),'off') <> 'on' then raise exception 'Le paiement en ligne arrive bientôt.'; end if;
  select * into pay from shop_payment where shop_id = p_shop;
  if p_payment = 'moncash' and not coalesce(pay.moncash,false) then raise exception 'Ce vendeur n''accepte pas MonCash.'; end if;
  if p_payment = 'natcash' and not coalesce(pay.natcash,false) then raise exception 'Ce vendeur n''accepte pas NatCash.'; end if;
  if p_payment in ('moncash','natcash') and coalesce(length(trim(p_payment_ref)),0) < 4 then raise exception 'Indiquez le numéro de la transaction.'; end if;
  select * into d from shop_delivery where shop_id = p_shop;
  if not has_physical then
    ship := 0;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department
      into nm, ph, dep from profiles where id=me;
  elsif p_pickup then
    if coalesce(d.mode,'separate') <> 'pickup' and not coalesce(d.allows_pickup,true) then raise exception 'Ce vendeur ne propose pas le retrait.'; end if;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department into nm, ph, dep from profiles where id = me;
  else
    if d.mode = 'pickup' then raise exception 'Ce vendeur propose uniquement le retrait sur place.'; end if;
    select full_name, phone, department, city, landmark into nm, ph, dep, cty, lmk from addresses where id = p_address and user_id = me;
    if nm is null then raise exception 'Choisissez une adresse de livraison.'; end if;
    select coalesce(bool_or(pr.ship_mode is null), false), coalesce(max(case when pr.ship_mode = 'fee' then pr.ship_fee_cents end), 0)
      into n_def, n_max
      from jsonb_array_elements(p_items) e join product_variants pv on pv.id = (e->>'variant_id')::uuid join products pr on pr.id = pv.product_id
      where pr.product_type='physical';
    if n_def and coalesce(d.mode,'separate') in ('separate','zones') then ship := coalesce((d.dept_fees->>dep)::bigint, d.fee_cents, 0); end if;
    ship := greatest(ship, n_max);
  end if;

  insert into orders(
    buyer_id, shop_id, payment_method, payment_ref, payment_status,
    subtotal_cents, shipping_cents, total_cents, delivery_mode,
    delivered_by, delivery_fee_cents,
    ship_name, ship_phone, ship_department, ship_city, ship_landmark, note
  )
  values (
    me, p_shop, p_payment, nullif(trim(p_payment_ref),''),
    case when p_payment in ('cash','online') then 'unpaid' else 'declared' end,
    0, ship, 0, case when p_pickup or not has_physical then 'pickup' else 'delivery' end,
    case when p_pickup or not has_physical then 'pickup' else 'seller' end, ship,
    nm, ph, dep, cty, lmk, nullif(trim(p_note),'')
  )
  returning id, number into oid, onum;

  for it in select * from jsonb_array_elements(p_items) loop
    select pv.*, pr.title, pr.shop_id as sid, pr.status as pst, pr.is_demo as demo, pr.cod_ok as cod, pr.product_type as ptype,
      pr.digital_kind as dkind, pr.course_instructor as course_instructor, pr.course_outline as course_outline,
      pr.max_per_buyer as pmax,
      coalesce(
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id = pv.id order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null and i.color = pv.color order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null order by i.is_primary desc, i.position limit 1)
      ) as img
    into v from product_variants pv join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid for update of pv;
    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then raise exception 'Un article n''est plus disponible.'; end if;
    if v.ptype='service' then raise exception 'Les services ne peuvent pas être commandés comme un article physique.'; end if;
    if v.ptype='digital' and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
    if v.ptype='physical' and p_payment = 'cash' and not v.cod then raise exception '« % » : le vendeur demande le paiement avant la livraison.', v.title; end if;
    q := (it->>'qty')::int;
    if q < 1 then raise exception 'Quantité invalide.'; end if;
    if v.pmax is not null and v.pmax >= 1 then
      -- Serialize per buyer/product so two concurrent checkouts cannot bypass the same limit.
      perform pg_advisory_xact_lock(hashtext(me::text),hashtext(v.product_id::text));
      select coalesce(sum(oi.qty),0) into n_bought
      from public.order_items oi
      join public.orders o on o.id=oi.order_id
      where oi.product_id=v.product_id
        and o.buyer_id=me
        and coalesce(o.fulfillment_state,'') not in ('cancelled','refunded','expired');
      if n_bought + q > v.pmax then
        raise exception 'La limite de % exemplaire(s) par acheteur est atteinte pour « % ».',v.pmax,v.title;
      end if;
    end if;
    if v.ptype<>'digital' and v.stock < q then raise exception 'Stock insuffisant pour « % » (reste %).', v.title, v.stock; end if;
    lt := public.line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q);
    if v.ptype='physical' then
      update product_variants set stock = stock - q where id = v.id;
    end if;
    insert into order_items(order_id, product_id, variant_id, title, variant_label, image_path, product_type, digital_kind, course_instructor, course_outline, unit_price_cents, qty, line_total_cents)
    values (oid, v.product_id, v.id, v.title, nullif(concat_ws(' · ', v.size, v.color),''), v.img, v.ptype,
      coalesce(v.dkind,'file'), v.course_instructor, coalesce(v.course_outline,'[]'::jsonb),
      round(lt::numeric/q)::bigint, q, lt);
    sub := sub + lt; n := n + 1;
  end loop;
  if n = 0 then raise exception 'Panier vide.'; end if;
  update orders set subtotal_cents = sub, total_cents = sub + ship where id = oid;
  insert into order_events(order_id, status, actor_id, note) values (oid, 'pending', me, 'Commande passée');
  return query select oid, onum;
end
$function$;


-- Digital file access is granted by RLS from confirmed payment status.
-- Do not mark a digital order as delivered here: status=delivered also
-- releases seller payouts and triggers referral/partner commissions.

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'livres','Livres papier',9,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='livres' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('livres-romans','Romans et littérature',1),
  ('livres-scolaires','Livres scolaires et universitaires',2),
  ('livres-pratiques','Guides et ouvrages pratiques',3),
  ('livres-enfants','Livres pour enfants',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='livres' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'numerique','Produits numériques',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='numerique' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'services','Services et prestations',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='services' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('numerique-livres','Livres et guides numériques',1),
  ('numerique-formations','Cours et formations',2),
  ('numerique-modeles','Modèles, documents et fichiers',3),
  ('numerique-audio-video','Audio et vidéo',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='numerique' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('services-conseil','Conseil et assistance',1),
  ('services-reparation','Réparation et entretien',2),
  ('services-cours','Cours particuliers',3),
  ('services-beaute','Beauté et bien-être',4),
  ('services-evenementiel','Événementiel et photographie',5)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='services' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

COMMIT;

  AND split_part(name,'/',2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
);

CREATE OR REPLACE FUNCTION public.guard_product_type_publish()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF NEW.status='published' AND NEW.product_type IN ('digital','service') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id
        AND (c.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END
          OR root.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END)
    ) THEN
      RAISE EXCEPTION 'La catégorie choisie ne correspond pas au type de fiche (%).', NEW.product_type;
    END IF;
  ELSIF NEW.status='published' AND NEW.product_type='physical' AND EXISTS (
    SELECT 1
    FROM public.categories c
    LEFT JOIN public.categories root ON root.id=c.parent_id
    WHERE c.id=NEW.category_id AND (c.slug IN ('numerique','services') OR root.slug IN ('numerique','services'))
  ) THEN
    RAISE EXCEPTION 'Un produit physique doit être placé dans un rayon physique.';
  END IF;

  IF NEW.status='published' AND NEW.product_type='digital' THEN
    IF NEW.digital_kind='ebook' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-livres' OR root.slug='numerique' AND c.slug='numerique-livres')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des e-books et livres numériques.';
    END IF;
    IF NEW.digital_kind='course' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-formations' OR root.slug='numerique' AND c.slug='numerique-formations')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des cours et formations.';
    END IF;
    IF NEW.digital_kind='course' AND (
      nullif(trim(NEW.course_instructor),'') IS NULL
      OR NEW.course_format IS NULL
      OR jsonb_array_length(NEW.course_outline)=0
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.course_outline) m
        WHERE jsonb_typeof(m->'lessons')='array'
          AND jsonb_array_length(m->'lessons')>0
      )
    ) THEN
      RAISE EXCEPTION 'Ajoutez un formateur, le format et au moins un module avec une leçon.';
    END IF;
  END IF;
  IF NEW.status='published' AND NEW.product_type='digital'
     AND NOT EXISTS (SELECT 1 FROM public.product_digital_assets a WHERE a.product_id=NEW.id AND a.is_active) THEN
    RAISE EXCEPTION 'Ajoutez au moins un fichier numérique avant la publication.';
  END IF;
  IF NEW.status='published' AND NEW.product_type='service'
     AND (NEW.service_duration_minutes IS NULL OR NEW.service_duration_minutes NOT BETWEEN 15 AND 1440
       OR NEW.service_delivery_mode IS NULL) THEN
    RAISE EXCEPTION 'Indiquez la durée et le mode de réalisation du service.';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS products_guard_product_type_publish ON public.products;
CREATE TRIGGER products_guard_product_type_publish
BEFORE INSERT OR UPDATE OF status,product_type,service_duration_minutes,service_delivery_mode
ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_product_type_publish();

CREATE OR REPLACE FUNCTION public.place_order(p_shop uuid, p_items jsonb, p_address uuid, p_payment text, p_payment_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_pickup boolean DEFAULT false)
 RETURNS TABLE(order_id uuid, order_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid(); it jsonb; v record; d record; pay record;
  nm text; ph text; dep text; cty text; lmk text; q int; lt bigint;
  sub bigint := 0; ship bigint := 0; n_def boolean; n_max bigint; oid uuid; onum text; n int := 0;
  n_bought bigint := 0;
  has_physical boolean := false; has_digital boolean := false; has_service boolean := false;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  if exists(select 1 from profiles where id = me and is_blocked) then raise exception 'Ce compte est bloqué.'; end if;
  if not exists(select 1 from public.profiles where id=me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour passer une commande.';
  end if;
  if not public.shop_is_public(p_shop) then raise exception 'Cette boutique n''accepte pas de commande pour le moment.'; end if;
  if exists(select 1 from shops where id = p_shop and owner_id = me) then raise exception 'Vous ne pouvez pas commander dans votre propre boutique.'; end if;
  if p_payment not in ('cash','moncash','natcash','online') then raise exception 'Mode de paiement inconnu.'; end if;
  select
    coalesce(bool_or(pr.product_type='physical'),false),
    coalesce(bool_or(pr.product_type='digital'),false),
    coalesce(bool_or(pr.product_type='service'),false)
  into has_physical,has_digital,has_service
  from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e
  join public.product_variants pv on pv.id=(e->>'variant_id')::uuid
  join public.products pr on pr.id=pv.product_id
  where pr.shop_id=p_shop;
  if has_service then raise exception 'Les services se réservent directement auprès de la boutique.'; end if;
  if has_digital and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
  if p_payment = 'online' and coalesce((select value from app_settings where key='online_pay'),'off') <> 'on' then raise exception 'Le paiement en ligne arrive bientôt.'; end if;
  select * into pay from shop_payment where shop_id = p_shop;
  if p_payment = 'moncash' and not coalesce(pay.moncash,false) then raise exception 'Ce vendeur n''accepte pas MonCash.'; end if;
  if p_payment = 'natcash' and not coalesce(pay.natcash,false) then raise exception 'Ce vendeur n''accepte pas NatCash.'; end if;
  if p_payment in ('moncash','natcash') and coalesce(length(trim(p_payment_ref)),0) < 4 then raise exception 'Indiquez le numéro de la transaction.'; end if;
  select * into d from shop_delivery where shop_id = p_shop;
  if not has_physical then
    ship := 0;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department
      into nm, ph, dep from profiles where id=me;
  elsif p_pickup then
    if coalesce(d.mode,'separate') <> 'pickup' and not coalesce(d.allows_pickup,true) then raise exception 'Ce vendeur ne propose pas le retrait.'; end if;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department into nm, ph, dep from profiles where id = me;
  else
    if d.mode = 'pickup' then raise exception 'Ce vendeur propose uniquement le retrait sur place.'; end if;
    select full_name, phone, department, city, landmark into nm, ph, dep, cty, lmk from addresses where id = p_address and user_id = me;
    if nm is null then raise exception 'Choisissez une adresse de livraison.'; end if;
    select coalesce(bool_or(pr.ship_mode is null), false), coalesce(max(case when pr.ship_mode = 'fee' then pr.ship_fee_cents end), 0)
      into n_def, n_max
      from jsonb_array_elements(p_items) e join product_variants pv on pv.id = (e->>'variant_id')::uuid join products pr on pr.id = pv.product_id
      where pr.product_type='physical';
    if n_def and coalesce(d.mode,'separate') in ('separate','zones') then ship := coalesce((d.dept_fees->>dep)::bigint, d.fee_cents, 0); end if;
    ship := greatest(ship, n_max);
  end if;

  insert into orders(
    buyer_id, shop_id, payment_method, payment_ref, payment_status,
    subtotal_cents, shipping_cents, total_cents, delivery_mode,
    delivered_by, delivery_fee_cents,
    ship_name, ship_phone, ship_department, ship_city, ship_landmark, note
  )
  values (
    me, p_shop, p_payment, nullif(trim(p_payment_ref),''),
    case when p_payment in ('cash','online') then 'unpaid' else 'declared' end,
    0, ship, 0, case when p_pickup or not has_physical then 'pickup' else 'delivery' end,
    case when p_pickup or not has_physical then 'pickup' else 'seller' end, ship,
    nm, ph, dep, cty, lmk, nullif(trim(p_note),'')
  )
  returning id, number into oid, onum;

  for it in select * from jsonb_array_elements(p_items) loop
    select pv.*, pr.title, pr.shop_id as sid, pr.status as pst, pr.is_demo as demo, pr.cod_ok as cod, pr.product_type as ptype, pr.max_per_buyer as pmax,
      coalesce(
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id = pv.id order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null and i.color = pv.color order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null order by i.is_primary desc, i.position limit 1)
      ) as img
    into v from product_variants pv join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid for update of pv;
    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then raise exception 'Un article n''est plus disponible.'; end if;
    if v.ptype='service' then raise exception 'Les services ne peuvent pas être commandés comme un article physique.'; end if;
    if v.ptype='digital' and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
    if v.ptype='physical' and p_payment = 'cash' and not v.cod then raise exception '« % » : le vendeur demande le paiement avant la livraison.', v.title; end if;
    q := (it->>'qty')::int;
    if q < 1 then raise exception 'Quantité invalide.'; end if;
    if v.pmax is not null and v.pmax >= 1 then
      -- Serialize per buyer/product so two concurrent checkouts cannot bypass the same limit.
      perform pg_advisory_xact_lock(hashtext(me::text),hashtext(v.product_id::text));
      select coalesce(sum(oi.qty),0) into n_bought
      from public.order_items oi
      join public.orders o on o.id=oi.order_id
      where oi.product_id=v.product_id
        and o.buyer_id=me
        and coalesce(o.fulfillment_state,'') not in ('cancelled','refunded','expired');
      if n_bought + q > v.pmax then
        raise exception 'La limite de % exemplaire(s) par acheteur est atteinte pour « % ».',v.pmax,v.title;
      end if;
    end if;
    if v.ptype<>'digital' and v.stock < q then raise exception 'Stock insuffisant pour « % » (reste %).', v.title, v.stock; end if;
    lt := public.line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q);
    if v.ptype='physical' then
      update product_variants set stock = stock - q where id = v.id;
    end if;
    insert into order_items(order_id, product_id, variant_id, title, variant_label, image_path, product_type, unit_price_cents, qty, line_total_cents)
    values (oid, v.product_id, v.id, v.title, nullif(concat_ws(' · ', v.size, v.color),''), v.img, v.ptype, round(lt::numeric/q)::bigint, q, lt);
    sub := sub + lt; n := n + 1;
  end loop;
  if n = 0 then raise exception 'Panier vide.'; end if;
  update orders set subtotal_cents = sub, total_cents = sub + ship where id = oid;
  insert into order_events(order_id, status, actor_id, note) values (oid, 'pending', me, 'Commande passée');
  return query select oid, onum;
end
$function$;


-- Digital file access is granted by RLS from confirmed payment status.
-- Do not mark a digital order as delivered here: status=delivered also
-- releases seller payouts and triggers referral/partner commissions.

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'livres','Livres papier',9,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='livres' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('livres-romans','Romans et littérature',1),
  ('livres-scolaires','Livres scolaires et universitaires',2),
  ('livres-pratiques','Guides et ouvrages pratiques',3),
  ('livres-enfants','Livres pour enfants',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='livres' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'numerique','Produits numériques',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='numerique' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'services','Services et prestations',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='services' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('numerique-livres','Livres et guides numériques',1),
  ('numerique-formations','Cours et formations',2),
  ('numerique-modeles','Modèles, documents et fichiers',3),
  ('numerique-audio-video','Audio et vidéo',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='numerique' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('services-conseil','Conseil et assistance',1),
  ('services-reparation','Réparation et entretien',2),
  ('services-cours','Cours particuliers',3),
  ('services-beaute','Beauté et bien-être',4),
  ('services-evenementiel','Événementiel et photographie',5)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='services' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

COMMIT;

  AND EXISTS (
    SELECT 1 FROM public.product_digital_assets a
    JOIN public.products p ON p.id=a.product_id
    WHERE a.storage_path=name
      AND (
        public.owns_product(p.id) OR public.is_admin()
        OR private.influencer_shop_has_permission(p.shop_id,'media.manage')
      )
  )
);

CREATE OR REPLACE FUNCTION public.guard_product_type_publish()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF NEW.status='published' AND NEW.product_type IN ('digital','service') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id
        AND (c.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END
          OR root.slug=CASE WHEN NEW.product_type='digital' THEN 'numerique' ELSE 'services' END)
    ) THEN
      RAISE EXCEPTION 'La catégorie choisie ne correspond pas au type de fiche (%).', NEW.product_type;
    END IF;
  ELSIF NEW.status='published' AND NEW.product_type='physical' AND EXISTS (
    SELECT 1
    FROM public.categories c
    LEFT JOIN public.categories root ON root.id=c.parent_id
    WHERE c.id=NEW.category_id AND (c.slug IN ('numerique','services') OR root.slug IN ('numerique','services'))
  ) THEN
    RAISE EXCEPTION 'Un produit physique doit être placé dans un rayon physique.';
  END IF;

  IF NEW.status='published' AND NEW.product_type='digital' THEN
    IF NEW.digital_kind='ebook' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-livres' OR root.slug='numerique' AND c.slug='numerique-livres')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des e-books et livres numériques.';
    END IF;
    IF NEW.digital_kind='course' AND NOT EXISTS (
      SELECT 1 FROM public.categories c
      LEFT JOIN public.categories root ON root.id=c.parent_id
      WHERE c.id=NEW.category_id AND (c.slug='numerique-formations' OR root.slug='numerique' AND c.slug='numerique-formations')
    ) THEN
      RAISE EXCEPTION 'Choisissez la catégorie des cours et formations.';
    END IF;
    IF NEW.digital_kind='course' AND (
      nullif(trim(NEW.course_instructor),'') IS NULL
      OR NEW.course_format IS NULL
      OR jsonb_array_length(NEW.course_outline)=0
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.course_outline) m
        WHERE jsonb_typeof(m->'lessons')='array'
          AND jsonb_array_length(m->'lessons')>0
      )
    ) THEN
      RAISE EXCEPTION 'Ajoutez un formateur, le format et au moins un module avec une leçon.';
    END IF;
  END IF;
  IF NEW.status='published' AND NEW.product_type='digital'
     AND NOT EXISTS (SELECT 1 FROM public.product_digital_assets a WHERE a.product_id=NEW.id AND a.is_active) THEN
    RAISE EXCEPTION 'Ajoutez au moins un fichier numérique avant la publication.';
  END IF;
  IF NEW.status='published' AND NEW.product_type='service'
     AND (NEW.service_duration_minutes IS NULL OR NEW.service_duration_minutes NOT BETWEEN 15 AND 1440
       OR NEW.service_delivery_mode IS NULL) THEN
    RAISE EXCEPTION 'Indiquez la durée et le mode de réalisation du service.';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS products_guard_product_type_publish ON public.products;
CREATE TRIGGER products_guard_product_type_publish
BEFORE INSERT OR UPDATE OF status,product_type,service_duration_minutes,service_delivery_mode
ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_product_type_publish();

CREATE OR REPLACE FUNCTION public.place_order(p_shop uuid, p_items jsonb, p_address uuid, p_payment text, p_payment_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_pickup boolean DEFAULT false)
 RETURNS TABLE(order_id uuid, order_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid(); it jsonb; v record; d record; pay record;
  nm text; ph text; dep text; cty text; lmk text; q int; lt bigint;
  sub bigint := 0; ship bigint := 0; n_def boolean; n_max bigint; oid uuid; onum text; n int := 0;
  n_bought bigint := 0;
  has_physical boolean := false; has_digital boolean := false; has_service boolean := false;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  if exists(select 1 from profiles where id = me and is_blocked) then raise exception 'Ce compte est bloqué.'; end if;
  if not exists(select 1 from public.profiles where id=me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour passer une commande.';
  end if;
  if not public.shop_is_public(p_shop) then raise exception 'Cette boutique n''accepte pas de commande pour le moment.'; end if;
  if exists(select 1 from shops where id = p_shop and owner_id = me) then raise exception 'Vous ne pouvez pas commander dans votre propre boutique.'; end if;
  if p_payment not in ('cash','moncash','natcash','online') then raise exception 'Mode de paiement inconnu.'; end if;
  select
    coalesce(bool_or(pr.product_type='physical'),false),
    coalesce(bool_or(pr.product_type='digital'),false),
    coalesce(bool_or(pr.product_type='service'),false)
  into has_physical,has_digital,has_service
  from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) e
  join public.product_variants pv on pv.id=(e->>'variant_id')::uuid
  join public.products pr on pr.id=pv.product_id
  where pr.shop_id=p_shop;
  if has_service then raise exception 'Les services se réservent directement auprès de la boutique.'; end if;
  if has_digital and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
  if p_payment = 'online' and coalesce((select value from app_settings where key='online_pay'),'off') <> 'on' then raise exception 'Le paiement en ligne arrive bientôt.'; end if;
  select * into pay from shop_payment where shop_id = p_shop;
  if p_payment = 'moncash' and not coalesce(pay.moncash,false) then raise exception 'Ce vendeur n''accepte pas MonCash.'; end if;
  if p_payment = 'natcash' and not coalesce(pay.natcash,false) then raise exception 'Ce vendeur n''accepte pas NatCash.'; end if;
  if p_payment in ('moncash','natcash') and coalesce(length(trim(p_payment_ref)),0) < 4 then raise exception 'Indiquez le numéro de la transaction.'; end if;
  select * into d from shop_delivery where shop_id = p_shop;
  if not has_physical then
    ship := 0;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department
      into nm, ph, dep from profiles where id=me;
  elsif p_pickup then
    if coalesce(d.mode,'separate') <> 'pickup' and not coalesce(d.allows_pickup,true) then raise exception 'Ce vendeur ne propose pas le retrait.'; end if;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department into nm, ph, dep from profiles where id = me;
  else
    if d.mode = 'pickup' then raise exception 'Ce vendeur propose uniquement le retrait sur place.'; end if;
    select full_name, phone, department, city, landmark into nm, ph, dep, cty, lmk from addresses where id = p_address and user_id = me;
    if nm is null then raise exception 'Choisissez une adresse de livraison.'; end if;
    select coalesce(bool_or(pr.ship_mode is null), false), coalesce(max(case when pr.ship_mode = 'fee' then pr.ship_fee_cents end), 0)
      into n_def, n_max
      from jsonb_array_elements(p_items) e join product_variants pv on pv.id = (e->>'variant_id')::uuid join products pr on pr.id = pv.product_id
      where pr.product_type='physical';
    if n_def and coalesce(d.mode,'separate') in ('separate','zones') then ship := coalesce((d.dept_fees->>dep)::bigint, d.fee_cents, 0); end if;
    ship := greatest(ship, n_max);
  end if;

  insert into orders(
    buyer_id, shop_id, payment_method, payment_ref, payment_status,
    subtotal_cents, shipping_cents, total_cents, delivery_mode,
    delivered_by, delivery_fee_cents,
    ship_name, ship_phone, ship_department, ship_city, ship_landmark, note
  )
  values (
    me, p_shop, p_payment, nullif(trim(p_payment_ref),''),
    case when p_payment in ('cash','online') then 'unpaid' else 'declared' end,
    0, ship, 0, case when p_pickup or not has_physical then 'pickup' else 'delivery' end,
    case when p_pickup or not has_physical then 'pickup' else 'seller' end, ship,
    nm, ph, dep, cty, lmk, nullif(trim(p_note),'')
  )
  returning id, number into oid, onum;

  for it in select * from jsonb_array_elements(p_items) loop
    select pv.*, pr.title, pr.shop_id as sid, pr.status as pst, pr.is_demo as demo, pr.cod_ok as cod, pr.product_type as ptype, pr.max_per_buyer as pmax,
      coalesce(
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id = pv.id order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null and i.color = pv.color order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null order by i.is_primary desc, i.position limit 1)
      ) as img
    into v from product_variants pv join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid for update of pv;
    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then raise exception 'Un article n''est plus disponible.'; end if;
    if v.ptype='service' then raise exception 'Les services ne peuvent pas être commandés comme un article physique.'; end if;
    if v.ptype='digital' and p_payment<>'online' then raise exception 'Les produits numériques doivent être réglés en ligne via VAlex.'; end if;
    if v.ptype='physical' and p_payment = 'cash' and not v.cod then raise exception '« % » : le vendeur demande le paiement avant la livraison.', v.title; end if;
    q := (it->>'qty')::int;
    if q < 1 then raise exception 'Quantité invalide.'; end if;
    if v.pmax is not null and v.pmax >= 1 then
      -- Serialize per buyer/product so two concurrent checkouts cannot bypass the same limit.
      perform pg_advisory_xact_lock(hashtext(me::text),hashtext(v.product_id::text));
      select coalesce(sum(oi.qty),0) into n_bought
      from public.order_items oi
      join public.orders o on o.id=oi.order_id
      where oi.product_id=v.product_id
        and o.buyer_id=me
        and coalesce(o.fulfillment_state,'') not in ('cancelled','refunded','expired');
      if n_bought + q > v.pmax then
        raise exception 'La limite de % exemplaire(s) par acheteur est atteinte pour « % ».',v.pmax,v.title;
      end if;
    end if;
    if v.ptype<>'digital' and v.stock < q then raise exception 'Stock insuffisant pour « % » (reste %).', v.title, v.stock; end if;
    lt := public.line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q);
    if v.ptype='physical' then
      update product_variants set stock = stock - q where id = v.id;
    end if;
    insert into order_items(order_id, product_id, variant_id, title, variant_label, image_path, product_type, unit_price_cents, qty, line_total_cents)
    values (oid, v.product_id, v.id, v.title, nullif(concat_ws(' · ', v.size, v.color),''), v.img, v.ptype, round(lt::numeric/q)::bigint, q, lt);
    sub := sub + lt; n := n + 1;
  end loop;
  if n = 0 then raise exception 'Panier vide.'; end if;
  update orders set subtotal_cents = sub, total_cents = sub + ship where id = oid;
  insert into order_events(order_id, status, actor_id, note) values (oid, 'pending', me, 'Commande passée');
  return query select oid, onum;
end
$function$;


-- Digital file access is granted by RLS from confirmed payment status.
-- Do not mark a digital order as delivered here: status=delivered also
-- releases seller payouts and triggers referral/partner commissions.

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'livres','Livres papier',9,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='livres' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('livres-romans','Romans et littérature',1),
  ('livres-scolaires','Livres scolaires et universitaires',2),
  ('livres-pratiques','Guides et ouvrages pratiques',3),
  ('livres-enfants','Livres pour enfants',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='livres' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'numerique','Produits numériques',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='numerique' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT NULL,'services','Services et prestations',10,'none',true
WHERE NOT EXISTS (SELECT 1 FROM public.categories WHERE slug='services' AND parent_id IS NULL);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('numerique-livres','Livres et guides numériques',1),
  ('numerique-formations','Cours et formations',2),
  ('numerique-modeles','Modèles, documents et fichiers',3),
  ('numerique-audio-video','Audio et vidéo',4)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='numerique' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

INSERT INTO public.categories(parent_id,slug,label,position,measure_profile,is_active)
SELECT root.id,x.slug,x.label,x.position,'none',true
FROM (VALUES
  ('services-conseil','Conseil et assistance',1),
  ('services-reparation','Réparation et entretien',2),
  ('services-cours','Cours particuliers',3),
  ('services-beaute','Beauté et bien-être',4),
  ('services-evenementiel','Événementiel et photographie',5)
) AS x(slug,label,position)
JOIN public.categories root ON root.slug='services' AND root.parent_id IS NULL
WHERE NOT EXISTS (SELECT 1 FROM public.categories c WHERE c.slug=x.slug);

COMMIT;
