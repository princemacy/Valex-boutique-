-- Independent formats per product variant.
-- Existing base-unit stock and legacy lot pricing remain unchanged.

create table if not exists public.product_sale_formats (
  id uuid primary key default gen_random_uuid(),
  product_id uuid null references public.products(id) on delete set null,
  shop_id uuid null references public.shops(id) on delete set null,
  variant_id uuid null references public.product_variants(id) on delete set null,
  format_kind text not null check (format_kind in ('pack','carton','bundle','other')),
  label text not null check (length(btrim(label)) between 1 and 80),
  units_per_sale integer not null check (units_per_sale between 2 and 100000),
  price_cents bigint not null check (price_cents > 0),
  stock integer not null default 0 check (stock >= 0),
  is_active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_sale_formats_active_variant_check
    check (not is_active or (product_id is not null and shop_id is not null and variant_id is not null))
);

create index if not exists product_sale_formats_variant_active_idx
  on public.product_sale_formats(variant_id, is_active, position);
create index if not exists product_sale_formats_product_active_idx
  on public.product_sale_formats(product_id, is_active);

alter table public.order_items
  add column if not exists sale_format_id uuid null,
  add column if not exists sale_format_label text null,
  add column if not exists sale_format_units integer null;

alter table public.order_items
  drop constraint if exists order_items_sale_format_id_fkey;
alter table public.order_items
  add constraint order_items_sale_format_id_fkey
  foreign key (sale_format_id) references public.product_sale_formats(id) on delete set null;

alter table public.order_items
  drop constraint if exists order_items_sale_format_units_check;
alter table public.order_items
  add constraint order_items_sale_format_units_check
  check (sale_format_units is null or sale_format_units between 2 and 100000);

create index if not exists order_items_sale_format_id_idx
  on public.order_items(sale_format_id)
  where sale_format_id is not null;

create or replace function public.validate_product_sale_format()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_product_shop uuid;
  v_variant_product uuid;
begin
  if not new.is_active and (new.product_id is null or new.shop_id is null or new.variant_id is null) then
    return new;
  end if;

  if new.product_id is null or new.shop_id is null or new.variant_id is null then
    raise exception 'Un format de vente actif doit être lié à un produit, une boutique et une variante.';
  end if;

  select p.shop_id into v_product_shop
  from public.products p
  where p.id = new.product_id;

  if v_product_shop is null or v_product_shop <> new.shop_id then
    raise exception 'La boutique du format ne correspond pas au produit.';
  end if;

  select pv.product_id into v_variant_product
  from public.product_variants pv
  where pv.id = new.variant_id;

  if v_variant_product is null or v_variant_product <> new.product_id then
    raise exception 'La variante choisie ne correspond pas au produit du format.';
  end if;

  return new;
end;
$$;

drop trigger if exists product_sale_formats_validate on public.product_sale_formats;
create trigger product_sale_formats_validate
before insert or update of product_id, shop_id, variant_id, is_active
on public.product_sale_formats
for each row execute function public.validate_product_sale_format();

create or replace function public.touch_product_sale_format_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists product_sale_formats_touch_updated_at on public.product_sale_formats;
create trigger product_sale_formats_touch_updated_at
before update on public.product_sale_formats
for each row execute function public.touch_product_sale_format_updated_at();

-- Keep historical format rows so an unpaid order can still return its reserved stock.
create or replace function public.deactivate_sale_formats_before_variant_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.product_sale_formats
  set is_active = false, variant_id = null
  where variant_id = old.id;
  return old;
end;
$$;

drop trigger if exists product_variants_deactivate_sale_formats on public.product_variants;
create trigger product_variants_deactivate_sale_formats
before delete on public.product_variants
for each row execute function public.deactivate_sale_formats_before_variant_delete();

create or replace function public.deactivate_sale_formats_before_product_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.product_sale_formats
  set is_active = false, variant_id = null, product_id = null
  where product_id = old.id;
  return old;
end;
$$;

drop trigger if exists products_deactivate_sale_formats on public.products;
create trigger products_deactivate_sale_formats
before delete on public.products
for each row execute function public.deactivate_sale_formats_before_product_delete();

alter table public.product_sale_formats enable row level security;

drop policy if exists product_sale_formats_public_read on public.product_sale_formats;
create policy product_sale_formats_public_read
on public.product_sale_formats for select to anon
using (is_active and product_id is not null and public.product_visible(product_id));

drop policy if exists product_sale_formats_authenticated_read on public.product_sale_formats;
create policy product_sale_formats_authenticated_read
on public.product_sale_formats for select to authenticated
using (
  (is_active and product_id is not null and public.product_visible(product_id))
  or (shop_id is not null and public.owns_shop(shop_id))
  or public.is_admin()
  or (shop_id is not null and private.influencer_shop_has_permission(shop_id, 'products.read'))
);

drop policy if exists product_sale_formats_insert_owner_or_delegate on public.product_sale_formats;
create policy product_sale_formats_insert_owner_or_delegate
on public.product_sale_formats for insert to authenticated
with check (
  (shop_id is not null and public.owns_shop(shop_id))
  or public.is_admin()
  or (shop_id is not null and private.influencer_shop_has_permission(shop_id, 'products.create'))
  or (shop_id is not null and private.influencer_shop_has_permission(shop_id, 'products.update'))
);

drop policy if exists product_sale_formats_update_owner_or_delegate on public.product_sale_formats;
create policy product_sale_formats_update_owner_or_delegate
on public.product_sale_formats for update to authenticated
using (
  (shop_id is not null and public.owns_shop(shop_id))
  or public.is_admin()
  or (shop_id is not null and private.influencer_shop_has_permission(shop_id, 'products.update'))
)
with check (
  (shop_id is not null and public.owns_shop(shop_id))
  or public.is_admin()
  or (shop_id is not null and private.influencer_shop_has_permission(shop_id, 'products.update'))
);

-- No client DELETE policy: formats are deactivated instead of erased.
revoke all on public.product_sale_formats from anon, authenticated;
grant select on public.product_sale_formats to anon, authenticated;
grant insert, update on public.product_sale_formats to authenticated;

-- A sale-format order item stores the charged format price and package count.
create or replace function public.place_order(
  p_shop uuid,
  p_items jsonb,
  p_address uuid,
  p_payment text,
  p_payment_ref text default null,
  p_note text default null,
  p_pickup boolean default false
)
returns table(order_id uuid, order_number text)
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  me uuid := auth.uid();
  it jsonb;
  v record;
  sf record;
  d record;
  pay record;
  nm text;
  ph text;
  dep text;
  cty text;
  lmk text;
  q int;
  lt bigint;
  sf_id uuid;
  sf_label text;
  sf_units integer;
  sub bigint := 0;
  ship bigint := 0;
  n_def boolean;
  n_max bigint;
  oid uuid;
  onum text;
  n int := 0;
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
    if coalesce(d.mode,'separate') <> 'pickup' and not coalesce(d.allows_pickup,true) then raise exception 'Ce vendeur ne propose pas le retrait.';
    end if;
    select nullif(trim(concat_ws(' ', first_name, last_name)),''), phone, department into nm, ph, dep from profiles where id = me;
  else
    if d.mode = 'pickup' then raise exception 'Ce vendeur propose uniquement le retrait sur place.'; end if;
    select full_name, phone, department, city, landmark into nm, ph, dep, cty, lmk from addresses where id = p_address and user_id = me;
    if nm is null then raise exception 'Choisissez une adresse de livraison.'; end if;
    select coalesce(bool_or(pr.ship_mode is null), false), coalesce(max(case when pr.ship_mode = 'fee' then pr.ship_fee_cents end), 0)
      into n_def, n_max
      from jsonb_array_elements(p_items) e
      join product_variants pv on pv.id = (e->>'variant_id')::uuid
      join products pr on pr.id = pv.product_id;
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
    0, ship, 0, case when p_pickup then 'pickup' else 'delivery' end,
    case when p_pickup then 'pickup' else 'seller' end, ship,
    nm, ph, dep, cty, lmk, nullif(trim(p_note),'')
  )
  returning id, number into oid, onum;

  for it in select * from jsonb_array_elements(p_items) loop
    select pv.*, pr.title, pr.shop_id as sid, pr.status as pst, pr.is_demo as demo, pr.cod_ok as cod,
      coalesce(
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id = pv.id order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null and i.color = pv.color order by i.is_primary desc, i.position limit 1),
        (select i.storage_path from public.product_images i where i.product_id = pr.id and i.variant_id is null order by i.is_primary desc, i.position limit 1)
      ) as img
    into v
    from product_variants pv
    join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid
    for update of pv;

    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then
      raise exception 'Un article n''est plus disponible.';
    end if;
    if p_payment = 'cash' and not v.cod then
      raise exception '« % » : le vendeur demande le paiement avant la livraison.', v.title;
    end if;

    q := nullif(it->>'qty','')::int;
    if q is null or q < 1 then raise exception 'Quantité invalide.'; end if;
    sf_id := nullif(trim(coalesce(it->>'sale_format_id','')),'')::uuid;
    sf_label := null;
    sf_units := null;

    if sf_id is not null then
      select *
      into sf
      from public.product_sale_formats
      where id = sf_id
        and variant_id = v.id
        and product_id = v.product_id
        and shop_id = p_shop
        and is_active = true
      for update;

      if sf.id is null then
        raise exception 'Ce format de vente n''est plus disponible. Actualisez le panier.';
      end if;
      if sf.stock < q then
        raise exception 'Stock insuffisant pour le format « % » de « % » (reste %).', sf.label, v.title, sf.stock;
      end if;

      lt := sf.price_cents::bigint * q::bigint;
      sf_label := sf.label;
      sf_units := sf.units_per_sale;
      update public.product_sale_formats set stock = stock - q where id = sf.id;
    else
      if v.stock < q then raise exception 'Stock insuffisant pour « % » (reste %).', v.title, v.stock; end if;
      lt := public.line_total(v.price_cents, v.lot3_cents, v.lot12_cents, q);
      update public.product_variants set stock = stock - q where id = v.id;
    end if;

    insert into order_items(
      order_id, product_id, variant_id, title, variant_label, image_path,
      unit_price_cents, qty, line_total_cents, sale_format_id, sale_format_label, sale_format_units
    )
    values (
      oid, v.product_id, v.id, v.title, nullif(concat_ws(' · ', v.size, v.color),''), v.img,
      round(lt::numeric/q)::bigint, q, lt, sf_id, sf_label, sf_units
    );

    sub := sub + lt;
    n := n + 1;
  end loop;

  if n = 0 then raise exception 'Panier vide.'; end if;
  update orders set subtotal_cents = sub, total_cents = sub + ship where id = oid;
  insert into order_events(order_id, status, actor_id, note) values (oid, 'pending', me, 'Commande passée');
  return query select oid, onum;
end
$function$;

create or replace function public._restock(o uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  update public.product_sale_formats sf
  set stock = sf.stock + oi.qty
  from public.order_items oi
  where oi.order_id = o
    and oi.sale_format_id = sf.id;

  update public.product_variants pv
  set stock = pv.stock + oi.qty
  from public.order_items oi
  where oi.order_id = o
    and oi.sale_format_id is null
    and oi.variant_id = pv.id;
end
$function$;

create or replace function public.checkout_place_order_group_v2(
  p_orders jsonb,
  p_address uuid,
  p_method text,
  p_idempotency_key text,
  p_provider text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  me uuid := auth.uid();
  v_environment text;
  v_existing public.checkout_groups%rowtype;
  v_group record;
  v_entry jsonb;
  v_shop uuid;
  v_items jsonb;
  v_pickup boolean;
  v_relay uuid;
  v_note text;
  v_order record;
  v_order_ids uuid[] := '{}'::uuid[];
  v_orders jsonb := '[]'::jsonb;
  v_shop_ids uuid[] := '{}'::uuid[];
  v_count integer := 0;
  v_hash text;
  v_total bigint := 0;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  perform private.take_limit('checkout_place_order_group',10,interval '10 minutes');

  if p_provider not in ('kobara','tranzak') then raise exception 'Prestataire de paiement invalide.'; end if;
  if p_method not in ('moncash','natcash') or (p_provider='kobara' and p_method<>'moncash') then
    raise exception 'Moyen de paiement indisponible pour ce prestataire.';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 or length(trim(p_idempotency_key)) > 120 then
    raise exception 'Clé de commande invalide.';
  end if;
  if p_orders is null or jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) < 1 or jsonb_array_length(p_orders) > 10 then
    raise exception 'Le panier doit contenir entre 1 et 10 boutiques.';
  end if;
  if coalesce((select value from public.app_settings where key='online_pay'),'off') <> 'on' then
    raise exception 'Le paiement central VAlex est temporairement indisponible.';
  end if;

  select mode into v_environment from public.payment_providers where code=p_provider and active=true;
  if v_environment is null or v_environment not in ('test','live') then
    raise exception 'Le paiement Kobara n’est pas encore activé.';
  end if;
  if exists(select 1 from public.profiles where id=me and is_blocked) then raise exception 'Ce compte ne peut pas passer de commande.'; end if;

  v_hash := md5(p_orders::text);
  select * into v_existing from public.checkout_groups
  where buyer_id=me and idempotency_key=trim(p_idempotency_key) for update;

  if v_existing.id is not null then
    if v_existing.provider <> p_provider or v_existing.method <> p_method or v_existing.environment <> v_environment
       or coalesce(v_existing.metadata->>'cart_hash','') <> v_hash then
      raise exception 'Cette clé a déjà été utilisée pour un autre panier.';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'order_id',o.id,'order_number',o.number,'shop_id',o.shop_id,'shop_name',s.name,
      'total_cents',o.total_cents,'status',o.status
    ) order by o.created_at,o.id),'[]'::jsonb), coalesce(sum(o.total_cents),0)
    into v_orders,v_total
    from public.checkout_group_orders c
    join public.orders o on o.id=c.order_id
    join public.shops s on s.id=o.shop_id
    where c.checkout_group_id=v_existing.id;

    return jsonb_build_object(
      'checkout_group_id',v_existing.id,'amount_cents',v_existing.amount_cents,
      'status',v_existing.status,'expires_at',v_existing.expires_at,'environment',v_existing.environment,
      'method',v_existing.method,'orders',v_orders,'reused',true
    );
  end if;

  if (
    select count(*) from (
      select value->>'shop_id' as shop_id
      from jsonb_array_elements(p_orders)
      group by value->>'shop_id'
    ) q
  ) <> jsonb_array_length(p_orders) then
    raise exception 'Une boutique apparaît plusieurs fois dans le panier.';
  end if;

  for v_entry in select value from jsonb_array_elements(p_orders) loop
    v_count := v_count + 1;
    if jsonb_typeof(v_entry) <> 'object' then raise exception 'Une ligne de commande est invalide.'; end if;
    v_shop := nullif(trim(v_entry->>'shop_id'),'')::uuid;
    v_items := v_entry->'items';
    v_pickup := coalesce((v_entry->>'pickup')::boolean,false);
    v_relay := nullif(trim(v_entry->>'relay_id'),'')::uuid;
    v_note := nullif(trim(v_entry->>'note'),'');
    if v_shop is null then raise exception 'Une boutique du panier est manquante.'; end if;
    if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) < 1 or jsonb_array_length(v_items) > 100 then
      raise exception 'La liste des articles d’une boutique est invalide.';
    end if;

    if (
      select count(*) from (
        select coalesce(value->>'variant_id','') as variant_id,
               coalesce(nullif(value->>'sale_format_id',''),'') as sale_format_id
        from jsonb_array_elements(v_items)
        group by coalesce(value->>'variant_id',''),
                 coalesce(nullif(value->>'sale_format_id',''),'')
      ) q
    ) <> jsonb_array_length(v_items) then
      raise exception 'Un format de vente apparaît plusieurs fois dans une même boutique.';
    end if;

    select * into v_order
    from public.place_order(
      v_shop, v_items,
      case when v_pickup then null else p_address end,
      'online', null, v_note, v_pickup
    );
    if v_order.order_id is null then raise exception 'La commande d’une boutique n’a pas pu être créée.'; end if;

    if v_relay is not null then
      if v_pickup then raise exception 'Choisissez soit le retrait, soit un relais VAlex.'; end if;
      perform public.order_use_relay(v_order.order_id,v_relay);
    end if;

    v_order_ids := array_append(v_order_ids,v_order.order_id);
    v_shop_ids := array_append(v_shop_ids,v_shop);
  end loop;

  if cardinality(v_order_ids) <> jsonb_array_length(p_orders) then
    raise exception 'Toutes les commandes du panier n’ont pas été créées.';
  end if;

  select * into v_group
  from public.checkout_group_create_v2(v_order_ids,p_method,trim(p_idempotency_key),p_provider);

  update public.checkout_groups
  set metadata=coalesce(metadata,'{}'::jsonb) ||
      jsonb_build_object('cart_hash',v_hash,'shop_count',cardinality(v_shop_ids),'order_count',cardinality(v_order_ids)),
      updated_at=now()
  where id=v_group.checkout_group_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,'order_number',o.number,'shop_id',o.shop_id,'shop_name',s.name,
    'total_cents',o.total_cents,'status',o.status
  ) order by o.created_at,o.id),'[]'::jsonb), coalesce(sum(o.total_cents),0)
  into v_orders,v_total
  from public.checkout_group_orders c
  join public.orders o on o.id=c.order_id
  join public.shops s on s.id=o.shop_id
  where c.checkout_group_id=v_group.checkout_group_id;

  if v_total <> v_group.amount_cents then raise exception 'Le total groupé ne correspond pas aux commandes.'; end if;
  return jsonb_build_object(
    'checkout_group_id',v_group.checkout_group_id,'amount_cents',v_group.amount_cents,
    'status',v_group.status,'expires_at',v_group.expires_at,'environment',v_environment,
    'method',p_method,'orders',v_orders,'reused',false
  );
end
$function$;

-- Keep the existing API entry point callable only by authenticated buyers.
revoke all on function public.checkout_place_order_group_v2(jsonb,uuid,text,text,text) from public, anon;
grant execute on function public.checkout_place_order_group_v2(jsonb,uuid,text,text,text) to authenticated;
-- place_order and _restock are internal helpers. Buyers must use the
-- rate-limited, idempotent checkout RPC; SECURITY DEFINER code invokes
-- these helpers with the function owner's privileges.
revoke all on function public.place_order(uuid,jsonb,uuid,text,text,text,boolean) from public, anon, authenticated;
revoke all on function public._restock(uuid) from public, anon, authenticated;


-- Public catalog uses the true lowest price across in-stock units and formats.
-- total_stock remains the count of individual units; sale_format_stock is
-- a separate count of available packages/cartons, never mixed into unit stock.
create or replace view public.catalog_products as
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
    ( SELECT min(prices.price_cents)
           FROM (
             SELECT v.price_cents FROM product_variants v
              WHERE v.product_id = p.id AND v.stock > 0
             UNION ALL
             SELECT sf.price_cents FROM public.product_sale_formats sf
              WHERE sf.product_id = p.id AND sf.is_active AND sf.stock > 0
           ) prices) AS min_price_cents,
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
    ( SELECT max(prices.price_cents)
           FROM (
             SELECT v.price_cents FROM product_variants v
              WHERE v.product_id = p.id AND v.stock > 0
             UNION ALL
             SELECT sf.price_cents FROM public.product_sale_formats sf
              WHERE sf.product_id = p.id AND sf.is_active AND sf.stock > 0
           ) prices) AS max_price_cents,
    p.piece_mode,
    p.included_pieces,
    p.delivery_scope,
    p.delivery_departments,
    ( SELECT COALESCE(sum(sf.stock), 0::bigint)
           FROM public.product_sale_formats sf
          WHERE sf.product_id = p.id AND sf.is_active) AS sale_format_stock
   FROM products p
     JOIN shops s ON s.id = p.shop_id
     JOIN categories c ON c.id = p.category_id
     LEFT JOIN categories r ON r.id = c.parent_id
  WHERE p.status = 'published'::product_status AND s.is_active AND s.status = 'approved'::shop_status;
