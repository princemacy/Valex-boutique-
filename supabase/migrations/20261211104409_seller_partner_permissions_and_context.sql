-- VAlex seller-partner: connect contractual permissions to existing RLS checks.
-- Keep the legacy influencer access path intact; add a second, independent
-- authorization path backed by active seller_partner_agreements.

create or replace function private.influencer_shop_has_permission(
  p_shop uuid,
  p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
  select
    exists (
      select 1
      from public.influencer_shop_access a
      join public.influencer_applications i on i.user_id = a.influencer_id
      where a.shop_id = p_shop
        and a.influencer_id = (select auth.uid())
        and a.status = 'active'
        and i.status = 'verified'
        and p_permission = any(a.permissions)
    )
    or exists (
      select 1
      from public.seller_partner_agreements a
      join public.shops s on s.id = a.shop_id and s.owner_id = a.seller_id
      where a.shop_id = p_shop
        and a.partner_id = (select auth.uid())
        and a.status = 'active'
        and a.starts_at <= now()
        and a.ends_at > now()
        and a.permissions @> array[p_permission]::text[]
    );
$function$;

revoke all on function private.influencer_shop_has_permission(uuid,text) from public, anon;
grant execute on function private.influencer_shop_has_permission(uuid,text) to authenticated;

comment on function private.influencer_shop_has_permission(uuid,text) is
'Checks delegated shop permissions for both the verified legacy influencer-access model and active seller_partner agreements. Revoked, expired, or not-yet-started seller contracts never authorize access.';

create or replace function public.seller_partner_shop_context(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_user uuid := (select auth.uid());
  v_shop public.shops%rowtype;
  v_agreement public.seller_partner_agreements%rowtype;
begin
  if v_user is null then
    raise exception 'Connectez-vous à VAlex.';
  end if;

  select a.* into v_agreement
  from public.seller_partner_agreements a
  join public.shops s on s.id = a.shop_id and s.owner_id = a.seller_id
  where a.shop_id = p_shop_id
    and a.partner_id = v_user
    and a.status = 'active'
    and a.starts_at <= now()
    and a.ends_at > now()
  limit 1;

  if v_agreement.id is null then
    raise exception 'Vous ne disposez plus d’un accès actif à cette boutique.';
  end if;

  select * into v_shop
  from public.shops
  where id = p_shop_id;

  if v_shop.id is null then
    raise exception 'Boutique introuvable.';
  end if;

  return jsonb_build_object(
    'shop', jsonb_build_object(
      'id', v_shop.id,
      'name', v_shop.name,
      'slug', v_shop.slug,
      'activity', v_shop.activity,
      'description', v_shop.description,
      'department', v_shop.department,
      'city', v_shop.city,
      'logo_url', v_shop.logo_url,
      'banner_url', v_shop.banner_url,
      'status', v_shop.status,
      'is_active', v_shop.is_active,
      'is_verified', v_shop.is_verified,
      'return_policy', v_shop.return_policy
    ),
    'agreement_id', v_agreement.id,
    'permissions', v_agreement.permissions,
    'commission_rate_bps', v_agreement.commission_rate_bps,
    'starts_at', v_agreement.starts_at,
    'ends_at', v_agreement.ends_at
  );
end;
$function$;

revoke all on function public.seller_partner_shop_context(uuid) from public, anon;
grant execute on function public.seller_partner_shop_context(uuid) to authenticated;

create or replace function public.seller_partner_shop_orders(p_shop_id uuid)
returns table(
  order_id uuid,
  order_number text,
  order_status text,
  order_created_at timestamptz,
  customer_name text,
  items jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
begin
  if not private.influencer_shop_has_permission(p_shop_id, 'orders.read') then
    raise exception 'Accès aux commandes non autorisé.';
  end if;

  return query
  select
    o.id,
    o.number,
    o.status::text,
    o.created_at,
    case
      when private.influencer_shop_has_permission(p_shop_id, 'orders.customer_name')
        then coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Client VAlex')
      else 'Client VAlex'
    end,
    coalesce((
      select jsonb_agg(
        jsonb_build_object('title', oi.title, 'quantity', oi.qty)
        order by oi.id
      )
      from public.order_items oi
      where oi.order_id = o.id
    ), '[]'::jsonb)
  from public.orders o
  left join public.profiles p on p.id = o.buyer_id
  where o.shop_id = p_shop_id
  order by o.created_at desc
  limit 200;
end;
$function$;

revoke all on function public.seller_partner_shop_orders(uuid) from public, anon;
grant execute on function public.seller_partner_shop_orders(uuid) to authenticated;

comment on function public.seller_partner_shop_orders(uuid) is
'Returns only order reference, status, creation date, optional customer name, and item titles/quantities to an active partner with orders.read. It never returns payment data, totals, phone numbers, or delivery addresses.';

create or replace function public.seller_partner_shop_content_update(
  p_shop_id uuid,
  p_name text default null,
  p_activity text default null,
  p_description text default null,
  p_logo_url text default null,
  p_banner_url text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
begin
  if not exists (
    select 1
    from public.seller_partner_agreements a
    join public.shops s on s.id = a.shop_id and s.owner_id = a.seller_id
    where a.shop_id = p_shop_id
      and a.partner_id = (select auth.uid())
      and a.status = 'active'
      and a.starts_at <= now()
      and a.ends_at > now()
      and a.permissions @> array['shop.content.update']::text[]
  ) then
    raise exception 'Modification du contenu de boutique non autorisée.';
  end if;

  if p_name is not null and length(trim(p_name)) not between 2 and 120 then
    raise exception 'Nom de boutique invalide.';
  end if;
  if p_activity is not null and length(trim(p_activity)) > 120 then
    raise exception 'Activité trop longue.';
  end if;
  if p_description is not null and length(p_description) > 4000 then
    raise exception 'Description trop longue.';
  end if;
  if p_logo_url is not null and (length(p_logo_url) > 1000 or p_logo_url !~* '^https://') then
    raise exception 'Adresse du logo invalide : utilisez une URL HTTPS.';
  end if;
  if p_banner_url is not null and (length(p_banner_url) > 1000 or p_banner_url !~* '^https://') then
    raise exception 'Adresse de la bannière invalide : utilisez une URL HTTPS.';
  end if;

  update public.shops
  set name = coalesce(nullif(trim(p_name), ''), name),
      activity = coalesce(nullif(trim(p_activity), ''), activity),
      description = coalesce(p_description, description),
      logo_url = coalesce(p_logo_url, logo_url),
      banner_url = coalesce(p_banner_url, banner_url)
  where id = p_shop_id;

  return found;
end;
$function$;

revoke all on function public.seller_partner_shop_content_update(uuid,text,text,text,text,text) from public, anon;
grant execute on function public.seller_partner_shop_content_update(uuid,text,text,text,text,text) to authenticated;

comment on function public.seller_partner_shop_content_update(uuid,text,text,text,text,text) is
'Allows an active seller partner with shop.content.update to change only public shop identity/content fields; owner, payment, security, wallet, and contact fields remain untouched.';


-- Enforce permission dependencies at the server boundary so the UI cannot
-- create unusable combinations such as edit-without-read or customer-name-without-orders.
create or replace function public.seller_partner_permissions_set(p_agreement_id uuid, p_permissions text[])
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_user uuid := (select auth.uid());
  v_allowed text[] := array[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name',
    'shop.content.update'
  ];
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if p_permissions is null or not (p_permissions <@ v_allowed) then
    raise exception 'Permissions invalides.';
  end if;
  if (
    'products.create' = any(p_permissions)
    or 'products.update' = any(p_permissions)
    or 'products.delete' = any(p_permissions)
    or 'media.manage' = any(p_permissions)
  ) and not ('products.read' = any(p_permissions)) then
    raise exception 'La consultation du catalogue est requise pour toute opération sur les produits.';
  end if;
  if (
    'products.create' = any(p_permissions)
    or 'products.delete' = any(p_permissions)
    or 'media.manage' = any(p_permissions)
  ) and not ('products.update' = any(p_permissions)) then
    raise exception 'La modification du catalogue est requise pour créer, supprimer ou gérer les photos des produits.';
  end if;
  if 'orders.customer_name' = any(p_permissions) and not ('orders.read' = any(p_permissions)) then
    raise exception 'La consultation des commandes est requise avant l’accès au nom du client.';
  end if;

  update public.seller_partner_agreements
  set permissions=p_permissions, permissions_updated_at=now(), updated_at=now()
  where id=p_agreement_id and seller_id=v_user and status='active'
    and starts_at<=now() and ends_at>now()
    and exists(select 1 from public.shops s where s.id=shop_id and s.owner_id=v_user);
  return found;
end;
$function$;

comment on function public.seller_partner_permissions_set(uuid,text[]) is
'Owner-only permission update with server-enforced dependency rules. Rights are scoped to one active shop contract.';
