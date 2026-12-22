-- Minimum facultatif de pièces par produit et par commande.
-- Le total est regroupé par produit, même si l'acheteur choisit plusieurs variantes.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS minimum_order_quantity integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND conname = 'products_minimum_order_quantity_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_minimum_order_quantity_check
      CHECK (minimum_order_quantity IS NULL OR minimum_order_quantity >= 1);
  END IF;
END
$$;

COMMENT ON COLUMN public.products.minimum_order_quantity IS
  'Minimum facultatif de pièces cumulées par produit et par commande; NULL signifie aucun minimum.';

CREATE OR REPLACE FUNCTION public.place_order(p_shop uuid, p_items jsonb, p_address uuid, p_payment text, p_payment_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_pickup boolean DEFAULT false)
 RETURNS TABLE(order_id uuid, order_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid(); it jsonb; v record; d record; pay record;
  nm text; ph text; dep text; cty text; lmk text; q int; lt bigint;
  sub bigint := 0; ship bigint := 0; n_def boolean; n_max bigint; oid uuid; onum text; n int := 0; v_min record;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  if exists(select 1 from profiles where id = me and is_blocked) then raise exception 'Ce compte est bloqué.'; end if;
  if not exists(select 1 from public.profiles where id=me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour passer une commande.';
  end if;
  if not public.shop_is_public(p_shop) then raise exception 'Cette boutique n''accepte pas de commande pour le moment.'; end if;
  if exists(select 1 from shops where id = p_shop and owner_id = me) then raise exception 'Vous ne pouvez pas commander dans votre propre boutique.'; end if;
  if p_payment not in ('cash','moncash','natcash','online') then raise exception 'Mode de paiement inconnu.'; end if;
  if p_payment = 'online' and coalesce((select value from app_settings where key='online_pay'),'off') <> 'on' then raise exception 'Le paiement en ligne arrive bientôt.'; end if;
  select * into pay from shop_payment where shop_id = p_shop;
  if p_payment = 'moncash' and not coalesce(pay.moncash,false) then raise exception 'Ce vendeur n''accepte pas MonCash.'; end if;
  if p_payment = 'natcash' and not coalesce(pay.natcash,false) then raise exception 'Ce vendeur n''accepte pas NatCash.'; end if;
  if p_payment in ('moncash','natcash') and coalesce(length(trim(p_payment_ref)),0) < 4 then raise exception 'Indiquez le numéro de la transaction.'; end if;
  select * into d from shop_delivery where shop_id = p_shop;
  if p_pickup then
    if coalesce(d.mode,'separate') <> 'pickup' and not coalesce(d.allows_pickup,true) then raise exception 'Ce vendeur ne propose pas le retrait.'; end if;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department into nm, ph, dep from profiles where id = me;
  else
    if d.mode = 'pickup' then raise exception 'Ce vendeur propose uniquement le retrait sur place.'; end if;
    select full_name, phone, department, city, landmark into nm, ph, dep, cty, lmk from addresses where id = p_address and user_id = me;
    if nm is null then raise exception 'Choisissez une adresse de livraison.'; end if;
    select coalesce(bool_or(pr.ship_mode is null), false), coalesce(max(case when pr.ship_mode = 'fee' then pr.ship_fee_cents end), 0)
      into n_def, n_max
      from jsonb_array_elements(p_items) e join product_variants pv on pv.id = (e->>'variant_id')::uuid join products pr on pr.id = pv.product_id;
    if n_def and coalesce(d.mode,'separate') in ('separate','zones') then ship := coalesce((d.dept_fees->>dep)::bigint, d.fee_cents, 0); end if;
    ship := greatest(ship, n_max);
  end if;

  -- Minimum de pièces par produit et par commande, toutes variantes confondues.
  if exists (
    select 1
    from jsonb_array_elements(p_items) as e(item)
    where coalesce((e.item->>'qty')::integer, 0) < 1
  ) then
    raise exception 'Quantité invalide.';
  end if;

  for v_min in
    select p.title, p.minimum_order_quantity,
           sum((e.item->>'qty')::bigint) as requested_qty
    from jsonb_array_elements(p_items) as e(item)
    join product_variants pv on pv.id = (e.item->>'variant_id')::uuid
    join products p on p.id = pv.product_id
    where p.shop_id = p_shop
    group by p.id, p.title, p.minimum_order_quantity
  loop
    if v_min.minimum_order_quantity is not null
       and v_min.requested_qty < v_min.minimum_order_quantity then
      raise exception '« % » : commande minimum de % pièces. Ajoutez encore % pièce(s).',
        v_min.title, v_min.minimum_order_quantity,
        v_min.minimum_order_quantity - v_min.requested_qty;
    end if;
  end loop;

  insert into orders(
    buyer_id, shop_id, payment_method, payment_ref, payment_status,
    subtotal_cents, shipping_cents, total_cents, delivery_mode,
    delivered_by, delivery_fee_cents,
    ship_name, ship_phone, ship_department, ship_city, ship_landmark, note
  )
  values (
    me, p_shop, p_payment, nullif(trim(p_payment_ref),''),
    case when p_payment in ('cash','online') then 'unpaid' else 'declared' end,
    0, ship, 0, case when p_pickup then 'pickup' else 'delivery' end,
    case when p_pickup then 'pickup' else 'seller' end, ship,
    nm, ph, dep, cty, lmk, nullif(trim(p_note),'')
  )
  returning id, number into oid, onum;

  for it in select * from jsonb_array_elements(p_items) loop
    select pv.*, pr.title, pr.shop_id as sid, pr.status as pst, pr.is_demo as demo, pr.cod_ok as cod,
      pr.delivery_scope, pr.delivery_departments,
      coalesce(
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id = pv.id order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null and i.color = pv.color order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null order by i.is_primary desc, i.position limit 1)
      ) as img
    into v from product_variants pv join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid for update of pv;
    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then raise exception 'Un article n''est plus disponible.'; end if;
    if not p_pickup and coalesce(v.delivery_scope,'all') = 'limited' then
      if dep is null
         or coalesce(cardinality(v.delivery_departments),0) = 0
         or not (dep = any(coalesce(v.delivery_departments, ARRAY[]::text[]))) then
        raise exception '« % » ne peut pas être livré dans le département « % ». Choisissez une adresse autorisée ou contactez le vendeur.',
          v.title, coalesce(dep,'non renseigné');
      end if;
    end if;
    if p_payment = 'cash' and not v.cod then raise exception '« % » : le vendeur demande le paiement avant la livraison.', v.title; end if;
    q := (it->>'qty')::int;
    if q < 1 then raise exception 'Quantité invalide.'; end if;
    if v.stock < q then raise exception 'Stock insuffisant pour « % » (reste %).', v.title, v.stock; end if;
    lt := public.line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q);
    update product_variants set stock = stock - q where id = v.id;
    insert into order_items(order_id, product_id, variant_id, title, variant_label, image_path, unit_price_cents, qty, line_total_cents)
    values (oid, v.product_id, v.id, v.title, nullif(concat_ws(' · ', v.size, v.color),''), v.img, round(lt::numeric/q)::bigint, q, lt);
    sub := sub + lt; n := n + 1;
  end loop;
  if n = 0 then raise exception 'Panier vide.'; end if;
  update orders set subtotal_cents = sub, total_cents = sub + ship where id = oid;
  insert into order_events(order_id, status, actor_id, note) values (oid, 'pending', me, 'Commande passée');
  return query select oid, onum;
end
$function$
;

CREATE OR REPLACE VIEW public.catalog_products WITH (security_invoker = true) AS
 SELECT p.id,
    p.title,
    p.description,
    p.condition,
    p.base_price_cents,
    p.compare_at_cents,
    p.published_at,
    p.created_at,
    p.is_demo,
    p.video_path,
    p.views,
    p.shop_id,
    ( SELECT min(v.price_cents) AS min
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS min_price_cents,
    ( SELECT COALESCE(sum(v.stock), 0::bigint) AS "coalesce"
           FROM product_variants v
          WHERE v.product_id = p.id) AS total_stock,
    ( SELECT i.storage_path
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)
          ORDER BY i.is_primary DESC, i."position"
         LIMIT 1) AS cover_path,
    ( SELECT array_agg(i.storage_path ORDER BY i.is_primary DESC, i."position") AS array_agg
           FROM product_images i
          WHERE i.product_id = p.id AND catalog_media_path_is_public(i.storage_path)) AS image_paths,
    s.name AS shop_name,
    s.slug AS shop_slug,
        CASE
            WHEN catalog_media_path_is_public(s.logo_url) THEN s.logo_url
            ELSE NULL::text
        END AS shop_logo,
    s.city AS shop_city,
    s.department AS shop_department,
    s.whatsapp AS shop_whatsapp,
    s.phone AS shop_phone,
    s.is_founder AS shop_founder,
    c.slug AS category_slug,
    c.label AS category_label,
    r.slug AS rayon_slug,
    r.label AS rayon_label,
    p.audience,
    s.created_at AS shop_since,
    product_sold(p.id) AS sold_count,
    ( SELECT round(avg(rv.rating), 1) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_avg,
    ( SELECT count(*) AS count
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS rating_count,
    ( SELECT round(100.0 * count(*) FILTER (WHERE rv.rating = 5)::numeric / NULLIF(count(*), 0)::numeric) AS round
           FROM reviews rv
          WHERE rv.product_id = p.id AND rv.moderation_status = 'published'::text) AS five_star_pct,
    ( SELECT count(DISTINCT v.color) AS count
           FROM product_variants v
          WHERE v.product_id = p.id AND v.color IS NOT NULL AND v.color <> ''::text) AS colors_count,
    s.is_verified AS shop_verified,
    p.occasions,
    p.age_group,
    p.kid_gender,
    p.plus_size,
    ( SELECT array_agg(x.hex) AS array_agg
           FROM ( SELECT DISTINCT ON ((COALESCE(v.color_hex, v.color))) COALESCE(v.color_hex, ''::text) AS hex,
                    v."position"
                   FROM product_variants v
                  WHERE v.product_id = p.id AND v.color_hex IS NOT NULL
                  ORDER BY (COALESCE(v.color_hex, v.color)), v."position") x) AS color_hexes,
    ( SELECT max(v.price_cents) AS max
           FROM product_variants v
          WHERE v.product_id = p.id AND v.stock > 0) AS max_price_cents,
    p.piece_mode,
    p.included_pieces,
    p.delivery_scope,
    p.delivery_departments,
    p.minimum_order_quantity
   FROM products p
     JOIN shops s ON s.id = p.shop_id
     JOIN categories c ON c.id = p.category_id
     LEFT JOIN categories r ON r.id = c.parent_id
  WHERE p.status = 'published'::product_status AND s.is_active AND s.status = 'approved'::shop_status;

ALTER VIEW public.catalog_products SET (security_invoker = true);

COMMIT;
