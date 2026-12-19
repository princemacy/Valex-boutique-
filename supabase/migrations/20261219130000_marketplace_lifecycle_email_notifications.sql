-- VAlex Marketplace: customer/seller lifecycle emails.
-- Messages are inserted into public.notifications and use the existing
-- notification_outbox + valex-brevo + Brevo delivery pipeline.
-- No historical notifications are generated and no emails are sent by this migration.

create or replace function private.is_transactional_notification_kind(p_kind text)
returns boolean
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    p_kind in ('order','money','support','security','ads','storage')
    or p_kind ~ '^(order_|money_|payment_|withdrawal_|refund_|dispute_|support_|security_|ad_|storage_|challenge_|influencer_|product_)',
    false
  );
$$;

create or replace function private.notify_marketplace_order_milestones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_shop_name text;
begin
  if new.payment_status is distinct from 'received'
     or new.status::text = 'cancelled' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.payment_status is not distinct from new.payment_status then
    return new;
  end if;

  select s.owner_id, s.name
    into v_seller, v_shop_name
  from public.shops s
  where s.id = new.shop_id
    and s.is_demo = false
    and s.is_active = true
    and s.status::text = 'approved';

  if not found or v_seller is null then
    return new;
  end if;

  if new.buyer_id is not null and not exists (
    select 1
    from public.orders o
    join public.shops sh on sh.id = o.shop_id
    where o.buyer_id = new.buyer_id
      and o.id <> new.id
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and sh.is_demo = false
  ) then
    perform public.notify_user(
      new.buyer_id,
      'order_first_purchase',
      'Félicitations pour votre premier achat !',
      'Vous venez de réaliser votre premier achat sur VAlex Boutique. Votre commande ' ||
        new.number || ' est confirmée. Merci de faire confiance aux boutiques locales !',
      'marketplace:first-purchase:' || new.buyer_id::text,
      jsonb_build_object(
        'url', '/#/commandes',
        'order_id', new.id,
        'order_number', new.number
      )
    );
  end if;

  if not exists (
    select 1
    from public.orders o
    join public.shops sh on sh.id = o.shop_id
    where sh.owner_id = v_seller
      and o.id <> new.id
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and sh.is_demo = false
  ) then
    perform public.notify_user(
      v_seller,
      'order_first_received',
      'Félicitations : votre première commande !',
      'Votre boutique ' || coalesce(v_shop_name, 'VAlex') ||
        ' vient de recevoir sa première commande confirmée (' || new.number ||
        '). Consultez votre espace vendeur pour la préparer et suivre chaque étape.',
      'marketplace:first-real-order:' || v_seller::text,
      jsonb_build_object(
        'url', '/#/commandes',
        'order_id', new.id,
        'order_number', new.number
      )
    );
  end if;

  return new;
end;
$$;

revoke all on function private.notify_marketplace_order_milestones() from public, anon, authenticated;

drop trigger if exists marketplace_order_milestones on public.orders;
create trigger marketplace_order_milestones
after insert or update of payment_status on public.orders
for each row execute function private.notify_marketplace_order_milestones();


create or replace function private.notify_marketplace_product_published()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_shop_name text;
  v_product_url text;
begin
  if new.status::text <> 'published' or new.is_demo then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status::text is not distinct from new.status::text then
    return new;
  end if;

  select s.owner_id, s.name
    into v_seller, v_shop_name
  from public.shops s
  where s.id = new.shop_id
    and s.is_demo = false
    and s.is_active = true
    and s.status::text = 'approved';

  if not found or v_seller is null then
    return new;
  end if;

  v_product_url := '/#/produit/' || new.id::text;

  if not exists (
    select 1
    from public.products p
    join public.shops sh on sh.id = p.shop_id
    where sh.owner_id = v_seller
      and p.id <> new.id
      and p.status::text = 'published'
      and p.is_demo = false
      and sh.is_demo = false
  ) then
    perform public.notify_user(
      v_seller,
      'product_first_published',
      'Félicitations pour votre première publication !',
      'Votre premier produit est maintenant publié sur VAlex Boutique. Votre boutique prend vie : pensez à soigner vos photos, votre description et votre stock.',
      'marketplace:first-published-product:' || v_seller::text,
      jsonb_build_object(
        'url', '/#/produits',
        'product_id', new.id,
        'product_title', new.title
      )
    );
  end if;

  insert into public.notifications (
    user_id, kind, title, body, data, dedupe_key
  )
  select
    f.user_id,
    'product_new',
    left('Nouveau produit chez ' || coalesce(v_shop_name, 'une boutique suivie'), 120),
    left(
      coalesce(v_shop_name, 'Une boutique que vous suivez') ||
      ' vient de publier « ' || new.title || ' ». Découvrez ce nouvel article sur VAlex Boutique.',
      500
    ),
    jsonb_build_object(
      'url', v_product_url,
      'product_id', new.id,
      'shop_id', new.shop_id
    ),
    'marketplace:new-product:' || new.id::text || ':' || f.user_id::text
  from public.follows f
  join public.profiles pr on pr.id = f.user_id
  where f.shop_id = new.shop_id
    and f.user_id <> v_seller
    and pr.is_blocked = false
  on conflict (dedupe_key) do nothing;

  return new;
end;
$$;

revoke all on function private.notify_marketplace_product_published() from public, anon, authenticated;

drop trigger if exists marketplace_product_published on public.products;
create trigger marketplace_product_published
after insert or update of status on public.products
for each row execute function private.notify_marketplace_product_published();


create or replace function private.notify_marketplace_completed_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_order_number text;
  v_item record;
  v_total_units bigint;
  v_current_units bigint;
  v_previous_units bigint;
  v_threshold integer;
begin
  if new.status <> 'confirmed_received' then
    return new;
  end if;

  select s.owner_id, o.number
    into v_seller, v_order_number
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.id = new.order_id
    and s.is_demo = false
    and o.status::text <> 'cancelled';

  if not found or v_seller is null then
    return new;
  end if;

  if not exists (
    select 1
    from public.order_events e
    join public.orders o on o.id = e.order_id
    join public.shops s on s.id = o.shop_id
    where s.owner_id = v_seller
      and s.is_demo = false
      and e.status = 'confirmed_received'
      and e.id <> new.id
  ) then
    perform public.notify_user(
      v_seller,
      'order_first_sale',
      'Votre première vente est confirmée !',
      'Félicitations ! Votre première vente sur VAlex Boutique est maintenant confirmée après réception par le client. Continuez à développer votre boutique.',
      'marketplace:first-confirmed-sale:' || v_seller::text,
      jsonb_build_object(
        'url', '/#/commandes',
        'order_id', new.order_id,
        'order_number', v_order_number
      )
    );
  end if;

  for v_item in
    select oi.product_id, sum(oi.qty)::bigint as current_units
    from public.order_items oi
    where oi.order_id = new.order_id
      and oi.product_id is not null
    group by oi.product_id
  loop
    select coalesce(sum(oi.qty), 0)::bigint
      into v_total_units
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = o.shop_id
    where oi.product_id = v_item.product_id
      and s.owner_id = v_seller
      and s.is_demo = false
      and o.status::text <> 'cancelled'
      and exists (
        select 1 from public.order_events e
        where e.order_id = o.id
          and e.status = 'confirmed_received'
      );

    v_current_units := v_item.current_units;
    v_previous_units := greatest(v_total_units - v_current_units, 0);

    if v_previous_units > 0 then
      select max(m.threshold)
        into v_threshold
      from unnest(array[5, 10, 25, 50]::integer[]) as m(threshold)
      where v_previous_units < m.threshold
        and v_total_units >= m.threshold;

      if v_threshold is not null then
        perform public.notify_user(
          v_seller,
          'product_popular',
          'Votre produit attire de plus en plus d’acheteurs !',
          '« ' || coalesce((
            select p.title from public.products p where p.id = v_item.product_id
          ), 'Votre produit') || ' » vient de franchir le cap de ' ||
            v_threshold::text || ' unités achetées et reçues. Bravo pour cette progression !',
          'marketplace:product-popular:' || v_item.product_id::text || ':' || v_threshold::text,
          jsonb_build_object(
            'url', '/#/produit/' || v_item.product_id::text,
            'product_id', v_item.product_id,
            'milestone_units', v_threshold
          )
        );
      end if;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function private.notify_marketplace_completed_sale() from public, anon, authenticated;

drop trigger if exists marketplace_completed_sale on public.order_events;
create trigger marketplace_completed_sale
after insert on public.order_events
for each row execute function private.notify_marketplace_completed_sale();


create or replace function private.notify_marketplace_variant_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_product_title text;
  v_product_url text;
  v_watch record;
  v_drop_pct numeric;
  v_event_stamp text;
begin
  if new.price_cents is not distinct from old.price_cents
     and new.stock is not distinct from old.stock then
    return new;
  end if;

  select p.title, s.owner_id
    into v_product_title, v_seller
  from public.products p
  join public.shops s on s.id = p.shop_id
  where p.id = new.product_id
    and p.status::text = 'published'
    and p.is_demo = false
    and s.is_demo = false
    and s.is_active = true
    and s.status::text = 'approved';

  if not found or v_seller is null then
    return new;
  end if;

  v_product_url := '/#/produit/' || new.product_id::text;
  v_event_stamp := to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDDHH24MISSUS');

  if old.price_cents > 0 and new.price_cents < old.price_cents then
    v_drop_pct := ((old.price_cents - new.price_cents)::numeric * 100) / old.price_cents;

    for v_watch in
      select w.id, w.user_id
      from public.buyer_product_watches w
      where w.product_id = new.product_id
        and w.status = 'active'
        and (w.target_price_cents is null or new.price_cents <= w.target_price_cents)
        and v_drop_pct >= coalesce(w.min_drop_pct, 5)
    loop
      perform public.notify_user(
        v_watch.user_id,
        'product_price_drop',
        'Le prix d’un produit suivi vient de baisser !',
        'Le prix de « ' || v_product_title || ' » est passé à ' ||
          replace(to_char(new.price_cents::numeric / 100, 'FM999999990.00'), '.', ',') ||
          ' GDS. Votre alerte de suivi a été déclenchée.',
        'marketplace:price-drop:' || v_watch.id::text || ':' ||
          new.id::text || ':' || new.price_cents::text || ':' || v_event_stamp,
        jsonb_build_object(
          'url', v_product_url,
          'product_id', new.product_id,
          'variant_id', new.id,
          'old_price_cents', old.price_cents,
          'new_price_cents', new.price_cents,
          'drop_percent', round(v_drop_pct, 1)
        )
      );
    end loop;
  end if;

  if old.stock > 5 and new.stock between 1 and 5 then
    perform public.notify_user(
      v_seller,
      'product_low_stock',
      'Attention : stock bientôt épuisé',
      'Il ne reste plus que ' || new.stock::text || ' unité(s) pour « ' ||
        v_product_title || ' ». Pensez à réapprovisionner votre boutique.',
      'marketplace:low-stock:' || new.id::text || ':' ||
        to_char(now() at time zone 'UTC', 'YYYYMMDD'),
      jsonb_build_object(
        'url', '/#/produits',
        'product_id', new.product_id,
        'variant_id', new.id,
        'remaining_stock', new.stock
      )
    );
  end if;

  if old.stock > 0 and new.stock = 0 then
    perform public.notify_user(
      v_seller,
      'product_out_of_stock',
      'Un produit vient d’être épuisé',
      'La variante de « ' || v_product_title ||
        ' » n’a plus de stock disponible. Mettez votre stock à jour pour éviter les commandes impossibles.',
      'marketplace:out-of-stock:' || new.id::text || ':' ||
        to_char(now() at time zone 'UTC', 'YYYYMMDD'),
      jsonb_build_object(
        'url', '/#/produits',
        'product_id', new.product_id,
        'variant_id', new.id,
        'remaining_stock', 0
      )
    );
  end if;

  if old.stock = 0 and new.stock > 0 then
    for v_watch in
      select w.id, w.user_id
      from public.buyer_product_watches w
      where w.product_id = new.product_id
        and w.status = 'active'
    loop
      perform public.notify_user(
        v_watch.user_id,
        'product_back_in_stock',
        'Un produit que vous suivez est de retour !',
        'Bonne nouvelle : « ' || v_product_title ||
          ' » est de nouveau disponible. Consultez sa fiche sur VAlex Boutique.',
        'marketplace:back-in-stock:' || v_watch.id::text || ':' ||
          new.id::text || ':' || v_event_stamp,
        jsonb_build_object(
          'url', v_product_url,
          'product_id', new.product_id,
          'variant_id', new.id,
          'available_stock', new.stock
        )
      );
    end loop;
  end if;

  return new;
end;
$$;

revoke all on function private.notify_marketplace_variant_change() from public, anon, authenticated;

drop trigger if exists marketplace_variant_change on public.product_variants;
create trigger marketplace_variant_change
after update of price_cents, stock on public.product_variants
for each row execute function private.notify_marketplace_variant_change();


create or replace function private.emit_seller_weekly_digest()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer := 0;
  v_week_key text;
begin
  v_week_key := to_char(
    date_trunc('week', now() at time zone 'America/Port-au-Prince'),
    'IYYYIW'
  );

  with seller_activity as (
    select
      s.owner_id,
      count(distinct o.id)::integer as order_count,
      coalesce(sum(oi.qty), 0)::bigint as item_count
    from public.shops s
    join public.orders o on o.shop_id = s.id
    left join public.order_items oi on oi.order_id = o.id
    where s.is_demo = false
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and o.created_at >= now() - interval '7 days'
      and o.created_at < now()
    group by s.owner_id
  )
  insert into public.notifications (
    user_id, kind, title, body, data, dedupe_key
  )
  select
    a.owner_id,
    'order_weekly_digest',
    'Votre récapitulatif hebdomadaire VAlex',
    'Cette semaine, vos boutiques ont reçu ' || a.order_count::text ||
      ' commande(s) confirmée(s) et vendu ' || a.item_count::text ||
      ' article(s). Consultez votre espace vendeur pour suivre les commandes et préparer la semaine à venir.',
    jsonb_build_object('url', '/#/commandes'),
    'marketplace:seller-weekly:' || a.owner_id::text || ':' || v_week_key
  from seller_activity a
  on conflict (dedupe_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function private.emit_seller_weekly_digest() from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'valex-seller-weekly-email';

select cron.schedule(
  'valex-seller-weekly-email',
  '0 14 * * 1',
  'select private.emit_seller_weekly_digest();'
);
