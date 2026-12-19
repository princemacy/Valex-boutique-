-- VAlex: distinguish one-time lifecycle emails from repeatable product-interest emails.
-- Price-drop alerts include saved favorites as well as explicit price watches.
-- Trending emails use verified unique buyers in the last seven days and target relevant users only.

create or replace function private.is_transactional_notification_kind(p_kind text)
returns boolean
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    p_kind in (
      'order','money','support','security','ads','storage',
      'product_first_published',
      'product_price_drop',
      'product_back_in_stock',
      'product_trending',
      'product_popular',
      'product_low_stock',
      'product_out_of_stock'
    )
    or p_kind ~ '^(order_|money_|payment_|withdrawal_|refund_|dispute_|support_|security_|ad_|storage_|challenge_|influencer_)',
    false
  );
$$;


-- Extend the existing settings RPC with an email channel.
-- Keep the old 3-argument overload intact for stale clients; it does not modify email_enabled.
create or replace function public.notification_preference_set(
  p_kind text,
  p_in_app boolean,
  p_push boolean,
  p_email boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_kind text;
begin
  if me is null then
    raise exception 'Connectez-vous.';
  end if;

  v_kind := lower(trim(coalesce(p_kind, '')));
  if v_kind !~ '^(\*|[a-z0-9_.-]{1,40})$' then
    raise exception 'Type de notification inconnu.';
  end if;

  insert into public.notification_preferences(
    user_id, kind, in_app_enabled, push_enabled, email_enabled
  ) values (
    me, v_kind, coalesce(p_in_app, true), coalesce(p_push, true), coalesce(p_email, true)
  )
  on conflict (user_id, kind) do update
  set in_app_enabled = excluded.in_app_enabled,
      push_enabled = excluded.push_enabled,
      email_enabled = excluded.email_enabled,
      updated_at = now();
end;
$$;

revoke all on function public.notification_preference_set(text,boolean,boolean,boolean) from public, anon;
grant execute on function public.notification_preference_set(text,boolean,boolean,boolean) to authenticated;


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
  v_recipient uuid;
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

  -- A favorite is a direct product-interest signal: every genuine price decrease can alert it.
  -- Explicit watches keep their own target price and minimum-drop threshold.
  -- UNION prevents a person who both favorited and watched the same product from receiving duplicates.
  if old.price_cents > 0 and new.price_cents < old.price_cents then
    v_drop_pct := ((old.price_cents - new.price_cents)::numeric * 100) / old.price_cents;

    for v_recipient in
      select distinct interested.user_id
      from (
        select f.user_id
        from public.favorites f
        where f.product_id = new.product_id

        union

        select w.user_id
        from public.buyer_product_watches w
        where w.product_id = new.product_id
          and w.status = 'active'
          and (w.target_price_cents is null or new.price_cents <= w.target_price_cents)
          and v_drop_pct >= coalesce(w.min_drop_pct, 5)
      ) interested
      join public.profiles pr on pr.id = interested.user_id
      where pr.is_blocked = false
        and interested.user_id <> v_seller
    loop
      perform public.notify_user(
        v_recipient,
        'product_price_drop',
        'Le prix d’un produit que vous aimez vient de baisser !',
        'Bonne nouvelle : le prix de « ' || v_product_title || ' » est passé à ' ||
          replace(to_char(new.price_cents::numeric / 100, 'FM999999990.00'), '.', ',') ||
          ' GDS. Vous aviez ajouté ce produit à vos favoris ou à votre suivi.',
        'marketplace:price-drop:' || new.product_id::text || ':' ||
          new.id::text || ':' || new.price_cents::text || ':' ||
          v_event_stamp || ':' || v_recipient::text,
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

  -- Seller stock alerts are operational messages, deduplicated by variant and day.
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

  -- A return-to-stock alert goes to favorites and active watches, once per restock event.
  if old.stock = 0 and new.stock > 0 then
    for v_recipient in
      select distinct interested.user_id
      from (
        select f.user_id
        from public.favorites f
        where f.product_id = new.product_id

        union

        select w.user_id
        from public.buyer_product_watches w
        where w.product_id = new.product_id
          and w.status = 'active'
      ) interested
      join public.profiles pr on pr.id = interested.user_id
      where pr.is_blocked = false
        and interested.user_id <> v_seller
    loop
      perform public.notify_user(
        v_recipient,
        'product_back_in_stock',
        'Un produit que vous aimez est de retour !',
        'Bonne nouvelle : « ' || v_product_title ||
          ' » est de nouveau disponible. Consultez sa fiche sur VAlex Boutique.',
        'marketplace:back-in-stock:' || new.product_id::text || ':' ||
          new.id::text || ':' || v_event_stamp || ':' || v_recipient::text,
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


create or replace function private.notify_marketplace_completed_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller uuid;
  v_shop_id uuid;
  v_order_number text;
  v_item record;
  v_product_title text;
  v_category_id uuid;
  v_published_at timestamptz;
  v_total_units bigint;
  v_current_units bigint;
  v_previous_units bigint;
  v_unit_threshold integer;
  v_previous_buyers integer;
  v_current_buyers integer;
  v_buyer_threshold integer;
  v_recipient uuid;
begin
  if new.status <> 'confirmed_received' then
    return new;
  end if;

  select s.owner_id, s.id, o.number
    into v_seller, v_shop_id, v_order_number
  from public.orders o
  join public.shops s on s.id = o.shop_id
  where o.id = new.order_id
    and s.is_demo = false
    and o.payment_status = 'received'
    and o.status::text <> 'cancelled';

  if not found or v_seller is null then
    return new;
  end if;

  -- ONE-TIME MILESTONE: first confirmed sale, protected by a permanent dedupe key.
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
    -- Seller sales milestones count only delivered/received units.
    select coalesce(sum(oi.qty), 0)::bigint
      into v_total_units
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = o.shop_id
    where oi.product_id = v_item.product_id
      and s.owner_id = v_seller
      and s.is_demo = false
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and exists (
        select 1 from public.order_events e
        where e.order_id = o.id
          and e.status = 'confirmed_received'
      );

    v_current_units := v_item.current_units;
    v_previous_units := greatest(v_total_units - v_current_units, 0);

    -- A first order can cross 5/10/25/50 units too; do not suppress that milestone.
    select max(m.threshold)
      into v_unit_threshold
    from unnest(array[5, 10, 25, 50]::integer[]) as m(threshold)
    where v_previous_units < m.threshold
      and v_total_units >= m.threshold;

    if v_unit_threshold is not null then
      perform public.notify_user(
        v_seller,
        'product_popular',
        'Votre produit attire de plus en plus d’acheteurs !',
        '« ' || coalesce((
          select p.title from public.products p where p.id = v_item.product_id
        ), 'Votre produit') || ' » vient de franchir le cap de ' ||
          v_unit_threshold::text || ' unités achetées et réceptionnées. Bravo !',
        'marketplace:product-popular:' || v_item.product_id::text || ':' || v_unit_threshold::text,
        jsonb_build_object(
          'url', '/#/produit/' || v_item.product_id::text,
          'product_id', v_item.product_id,
          'milestone_units', v_unit_threshold
        )
      );
    end if;

    -- REPEATABLE CUSTOMER ALERT: the recently published product is genuinely trending.
    -- We count distinct buyers (not quantities or clicks), with confirmed receipt in 7 days.
    select p.title, p.category_id, coalesce(p.published_at, p.created_at)
      into v_product_title, v_category_id, v_published_at
    from public.products p
    where p.id = v_item.product_id
      and p.status::text = 'published'
      and p.is_demo = false;

    if not found or v_published_at < now() - interval '30 days' then
      continue;
    end if;

    select
      count(distinct o.buyer_id) filter (where e.id <> new.id)::integer,
      count(distinct o.buyer_id)::integer
      into v_previous_buyers, v_current_buyers
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = o.shop_id
    join public.order_events e on e.order_id = o.id
    where oi.product_id = v_item.product_id
      and s.is_demo = false
      and o.payment_status = 'received'
      and o.status::text <> 'cancelled'
      and o.buyer_id is not null
      and e.status = 'confirmed_received'
      and e.created_at >= now() - interval '7 days';

    select max(m.threshold)
      into v_buyer_threshold
    from unnest(array[5, 10, 25, 50]::integer[]) as m(threshold)
    where coalesce(v_previous_buyers, 0) < m.threshold
      and coalesce(v_current_buyers, 0) >= m.threshold;

    if v_buyer_threshold is not null then
      -- Interested customers are people who favorited the same category recently
      -- or follow the product's shop. Buyers who already received this product are excluded.
      -- One trending email per recipient per 7 days prevents repeated blasts.
      for v_recipient in
        select distinct interested.user_id
        from (
          select f.user_id
          from public.favorites f
          join public.products liked on liked.id = f.product_id
          where liked.category_id = v_category_id
            and f.created_at >= now() - interval '180 days'

          union

          select fo.user_id
          from public.follows fo
          where fo.shop_id = v_shop_id
        ) interested
        join public.profiles pr on pr.id = interested.user_id
        where pr.is_blocked = false
          and interested.user_id <> v_seller
          and not exists (
            select 1
            from public.order_items bought
            join public.orders bo on bo.id = bought.order_id
            join public.order_events be on be.order_id = bo.id
            where bought.product_id = v_item.product_id
              and bo.buyer_id = interested.user_id
              and bo.payment_status = 'received'
              and bo.status::text <> 'cancelled'
              and be.status = 'confirmed_received'
          )
          and not exists (
            select 1
            from public.notifications recent
            where recent.user_id = interested.user_id
              and recent.kind = 'product_trending'
              and recent.created_at >= now() - interval '7 days'
          )
      loop
        perform public.notify_user(
          v_recipient,
          'product_trending',
          'Ce produit fait sensation sur VAlex !',
          'En 7 jours, ' || coalesce(v_current_buyers, 0)::text ||
            ' acheteurs différents ont commandé et réceptionné « ' ||
            v_product_title || ' ». Ce produit pourrait vous plaire : vous avez montré un intérêt pour cette catégorie.',
          'marketplace:product-trending:' || v_item.product_id::text || ':' ||
            v_buyer_threshold::text || ':' || v_recipient::text,
          jsonb_build_object(
            'url', '/#/produit/' || v_item.product_id::text,
            'product_id', v_item.product_id,
            'buyer_count_7d', v_current_buyers,
            'milestone_buyers', v_buyer_threshold
          )
        );
      end loop;
    end if;
  end loop;

  return new;
end;
$$;

revoke all on function private.notify_marketplace_completed_sale() from public, anon, authenticated;
