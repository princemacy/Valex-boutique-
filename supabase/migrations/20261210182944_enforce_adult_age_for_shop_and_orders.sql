-- Enforce VAlex's 18+ eligibility at the database boundary.
-- Missing-age users can still sign in and browse; they must confirm age before
-- creating a seller shop or placing a purchase. No existing profile data is changed.

CREATE OR REPLACE FUNCTION public.create_shop(p_name text, p_activity text, p_description text, p_department text, p_city text, p_phone text, p_logo_url text, p_referral_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid();
  v_slug text;
  v_base text;
  v_n integer := 2;
  v_shop uuid;
  v_ref uuid;
  v_ref_error text;
  v_logo text := nullif(btrim(coalesce(p_logo_url,'')),'');
  v_code text := nullif(upper(btrim(coalesce(p_referral_code,''))),'');
  v_inv_count integer := 0;
  v_invitation uuid;
begin
  if me is null then
    raise exception 'Connectez-vous pour ouvrir une boutique.';
  end if;
  if exists (select 1 from public.shops where owner_id=me) then
    raise exception 'Vous avez deja une boutique.';
  end if;
  if exists (select 1 from public.profiles where id=me and is_blocked) then
    raise exception 'Ce compte est suspendu.';
  end if;
  if not exists (select 1 from public.profiles where id=me and age >= 18) then
    raise exception 'Vous devez confirmer que vous avez au moins 18 ans pour ouvrir une boutique.';
  end if;
  if length(btrim(coalesce(p_name,''))) < 2 then
    raise exception 'Donnez un nom a votre boutique.';
  end if;
  if length(btrim(coalesce(p_activity,''))) < 4 then
    raise exception 'Decrivez ce que vous vendez en une phrase.';
  end if;
  if nullif(btrim(coalesce(p_department,'')),'') is null
     or nullif(btrim(coalesce(p_city,'')),'') is null then
    raise exception 'Choisissez un departement et une ville.';
  end if;

  if nullif(btrim(coalesce(p_phone,'')),'') is not null
     and btrim(p_phone) !~ '^[0-9]{8}$' then
    raise exception 'Le numéro affiché doit contenir exactement 8 chiffres.';
  end if;

  if v_logo is not null and (length(v_logo)>300 or v_logo !~ '^[A-Za-z0-9/_.-]+$') then
    raise exception 'Logo invalide.';
  end if;

  v_base:=private.shop_slugify(p_name);
  v_slug:=v_base;
  while exists(select 1 from public.shops where slug=v_slug) loop
    if v_n>50 then
      v_slug:=left(v_base,55)||'-'||substr(md5(random()::text),1,4);
      exit;
    end if;
    v_slug:=left(v_base,55)||'-'||v_n::text;
    v_n:=v_n+1;
  end loop;

  insert into public.shops(
    owner_id,name,slug,activity,description,department,city,phone,whatsapp,logo_url
  ) values (
    me,btrim(p_name),v_slug,btrim(p_activity),
    nullif(btrim(coalesce(p_description,'')),''),
    btrim(p_department),btrim(p_city),
    nullif(btrim(coalesce(p_phone,'')),''),
    nullif(btrim(coalesce(p_phone,'')),''),
    v_logo
  ) returning id into v_shop;

  if v_code is not null then
    begin
      v_ref:=private.referral_attach(v_shop,me,v_code);
    exception when others then
      v_ref:=null;
      v_ref_error:=sqlerrm;
    end;
  end if;

  select count(*), (array_agg(id order by accepted_at desc))[1]
  into v_inv_count,v_invitation
  from public.influencer_shop_invitations
  where accepted_by=me and status='accepted';

  if v_inv_count=1 then
    update public.influencer_shop_invitations
    set status='shop_created',shop_id=v_shop,updated_at=now()
    where id=v_invitation;
  end if;

  return jsonb_build_object(
    'shop_id',v_shop,'slug',v_slug,
    'referral_attached',v_ref is not null,'referral_error',v_ref_error
  );
end
$function$
;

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
    into v from product_variants pv join products pr on pr.id = pv.product_id
    where pv.id = (it->>'variant_id')::uuid for update of pv;
    if v.id is null or v.sid <> p_shop or v.pst <> 'published' or v.demo then raise exception 'Un article n''est plus disponible.'; end if;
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
