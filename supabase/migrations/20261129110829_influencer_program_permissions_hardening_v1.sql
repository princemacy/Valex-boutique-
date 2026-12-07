alter table public.influencer_shop_access_requests
  drop constraint if exists influencer_shop_access_requests_requested_permissions_check;
alter table public.influencer_shop_access_requests
  add constraint influencer_shop_access_requests_requested_permissions_check
  check (requested_permissions <@ ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name',
    'shop.content.update'
  ]::text[]);
alter table public.influencer_shop_access_requests
  drop constraint if exists influencer_shop_access_requests_level_permissions_check;
alter table public.influencer_shop_access_requests
  add constraint influencer_shop_access_requests_level_permissions_check
  check (
    (requested_access_level <> 'publisher'
      or (not ('orders.read'=any(requested_permissions))
          and not ('shop.content.update'=any(requested_permissions))))
    and
    (requested_access_level <> 'manager'
      or not ('shop.content.update'=any(requested_permissions)))
  );

alter table public.influencer_shop_access
  drop constraint if exists influencer_shop_access_permissions_check;
alter table public.influencer_shop_access
  add constraint influencer_shop_access_permissions_check
  check (permissions <@ ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name',
    'shop.content.update'
  ]::text[]);
alter table public.influencer_shop_access
  drop constraint if exists influencer_shop_access_level_permissions_check;
alter table public.influencer_shop_access
  add constraint influencer_shop_access_level_permissions_check
  check (
    (access_level <> 'publisher'
      or (not ('orders.read'=any(permissions))
          and not ('shop.content.update'=any(permissions))))
    and
    (access_level <> 'manager'
      or not ('shop.content.update'=any(permissions)))
  );

create or replace function private.influencer_group_is_member(p_group uuid,p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.influencer_group_members gm
    where gm.group_id=p_group and gm.user_id=p_user and gm.status='active'
  );
$$;
create or replace function private.influencer_group_is_owner(p_group uuid,p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.influencer_groups g
    where g.id=p_group and g.owner_id=p_user
  );
$$;
revoke all on function private.influencer_group_is_member(uuid,uuid) from public,anon;
revoke all on function private.influencer_group_is_owner(uuid,uuid) from public,anon;
grant execute on function private.influencer_group_is_member(uuid,uuid),
  private.influencer_group_is_owner(uuid,uuid) to authenticated;

drop policy if exists influencer_group_member_read on public.influencer_groups;
create policy influencer_group_member_read on public.influencer_groups
for select to authenticated
using (
  owner_id=(select auth.uid())
  or private.influencer_group_is_member(id,(select auth.uid()))
  or (select public.is_admin())
);

drop policy if exists influencer_group_members_self_read on public.influencer_group_members;
create policy influencer_group_members_self_read on public.influencer_group_members
for select to authenticated
using (
  user_id=(select auth.uid())
  or invited_by=(select auth.uid())
  or private.influencer_group_is_owner(group_id,(select auth.uid()))
  or (select public.is_admin())
);

drop policy if exists influencer_product_variants_select on public.product_variants;
create policy influencer_product_variants_select on public.product_variants
for select to authenticated
using (
  exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.read')
  )
);

create or replace function public.influencer_shop_content_update(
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
as $$
begin
  if not private.influencer_shop_has_permission(p_shop_id,'shop.content.update') then
    raise exception 'Modification du contenu de boutique non autorisee.';
  end if;
  if p_name is not null and length(trim(p_name)) not between 2 and 120 then
    raise exception 'Nom de boutique invalide.';
  end if;
  if p_activity is not null and length(trim(p_activity)) > 120 then
    raise exception 'Activite trop longue.';
  end if;
  if p_description is not null and length(p_description) > 4000 then
    raise exception 'Description trop longue.';
  end if;
  if p_logo_url is not null and length(p_logo_url) > 1000 then
    raise exception 'Adresse du logo trop longue.';
  end if;
  if p_banner_url is not null and length(p_banner_url) > 1000 then
    raise exception 'Adresse de la banniere trop longue.';
  end if;

  update public.shops
  set name=coalesce(nullif(trim(p_name),''),name),
      activity=coalesce(nullif(trim(p_activity),''),activity),
      description=coalesce(p_description,description),
      logo_url=coalesce(p_logo_url,logo_url),
      banner_url=coalesce(p_banner_url,banner_url)
  where id=p_shop_id;
  return found;
end;
$$;
revoke all on function public.influencer_shop_content_update(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.influencer_shop_content_update(uuid,text,text,text,text,text) to authenticated;
