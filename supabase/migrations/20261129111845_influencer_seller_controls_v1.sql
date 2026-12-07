create or replace function public.influencer_seller_pending_requests()
returns table(
  request_id uuid,
  shop_id uuid,
  shop_name text,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  requested_access_level text,
  requested_permissions text[],
  requested_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
begin
  return query
  select r.id,r.shop_id,s.name,r.influencer_id,a.public_name,a.bio,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'platform',sa.platform,'handle',sa.handle,'profile_url',sa.profile_url,
        'follower_count',sa.follower_count,'verification_status',sa.verification_status
      ) order by sa.platform)
      from public.influencer_social_accounts sa where sa.user_id=r.influencer_id
    ),'[]'::jsonb),
    r.requested_access_level,r.requested_permissions,r.created_at
  from public.influencer_shop_access_requests r
  join public.shops s on s.id=r.shop_id and s.owner_id=(select auth.uid())
  join public.influencer_applications a on a.user_id=r.influencer_id and a.status='verified'
  where r.seller_id=(select auth.uid()) and r.status='pending'
  order by r.created_at desc;
end;
$$;

create or replace function public.influencer_seller_access_list(p_shop_id uuid)
returns table(
  access_id uuid,
  influencer_id uuid,
  influencer_public_name text,
  influencer_bio text,
  social_accounts jsonb,
  access_level text,
  permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz,
  access_status text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
begin
  if not exists(select 1 from public.shops where id=p_shop_id and owner_id=(select auth.uid())) then
    raise exception 'Seul le proprietaire peut consulter les acces de cette boutique.';
  end if;
  return query
  select a.id,a.influencer_id,app.public_name,app.bio,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'platform',sa.platform,'handle',sa.handle,'profile_url',sa.profile_url,
        'follower_count',sa.follower_count,'verification_status',sa.verification_status
      ) order by sa.platform)
      from public.influencer_social_accounts sa where sa.user_id=a.influencer_id
    ),'[]'::jsonb),
    a.access_level,a.permissions,a.granted_at,
    at.commission_rate_bps,at.ends_at,a.status
  from public.influencer_shop_access a
  join public.influencer_applications app on app.user_id=a.influencer_id
  left join public.influencer_shop_attributions at
    on at.shop_id=a.shop_id and at.influencer_id=a.influencer_id
  where a.shop_id=p_shop_id
  order by a.granted_at desc;
end;
$$;

create or replace function public.influencer_shop_context(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_shop public.shops%rowtype;
  v_access public.influencer_shop_access%rowtype;
begin
  select * into v_access
  from public.influencer_shop_access
  where shop_id=p_shop_id
    and influencer_id=(select auth.uid())
    and status='active';
  if v_access.id is null or not private.influencer_shop_has_permission(p_shop_id,'products.read') then
    raise exception 'Vous ne disposez plus d un acces a cette boutique.';
  end if;
  select * into v_shop from public.shops where id=p_shop_id;
  if v_shop.id is null then raise exception 'Boutique introuvable.'; end if;

  return jsonb_build_object(
    'id',v_shop.id,'name',v_shop.name,'slug',v_shop.slug,
    'activity',v_shop.activity,'description',v_shop.description,
    'department',v_shop.department,'city',v_shop.city,
    'logo_url',v_shop.logo_url,'banner_url',v_shop.banner_url,
    'status',v_shop.status,'is_active',v_shop.is_active,
    'return_policy',v_shop.return_policy,
    'access_level',v_access.access_level,
    'permissions',v_access.permissions,
    'granted_at',v_access.granted_at
  );
end;
$$;

create or replace function public.influencer_shop_access_adjust(
  p_access_id uuid,
  p_access_level text,
  p_permissions text[],
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_access public.influencer_shop_access%rowtype;
  v_req public.influencer_shop_access_requests%rowtype;
begin
  select * into v_access
  from public.influencer_shop_access
  where id=p_access_id and seller_id=(select auth.uid()) and status='active'
  for update;
  if v_access.id is null
     or not exists(select 1 from public.shops where id=v_access.shop_id and owner_id=(select auth.uid())) then
    raise exception 'Acces actif introuvable pour cette boutique.';
  end if;
  select * into v_req from public.influencer_shop_access_requests where id=v_access.access_request_id;
  if p_access_level not in ('publisher','manager','extended')
     or p_permissions is null
     or not ('products.read'=any(p_permissions))
     or not (p_permissions <@ v_req.requested_permissions)
     or (p_access_level='publisher' and ('orders.read'=any(p_permissions) or 'shop.content.update'=any(p_permissions)))
     or (p_access_level='manager' and 'shop.content.update'=any(p_permissions))
     or ('orders.customer_name'=any(p_permissions) and not ('orders.read'=any(p_permissions))) then
    raise exception 'Les droits doivent rester dans les limites initialement demandees.';
  end if;
  update public.influencer_shop_access
  set access_level=p_access_level,permissions=p_permissions
  where id=v_access.id;
  insert into public.admin_logs(admin_id,action,target_type,target_id,details)
  values(
    (select auth.uid()),
    'influencer_access_adjust',
    'shop',
    v_access.shop_id::text,
    jsonb_build_object(
      'access_id',v_access.id,'level',p_access_level,
      'permissions',p_permissions,'note',nullif(left(trim(coalesce(p_note,'')),500),'')
    )
  );
  return true;
end;
$$;

revoke all on function public.influencer_seller_pending_requests() from public,anon;
grant execute on function public.influencer_seller_pending_requests() to authenticated;
revoke all on function public.influencer_seller_access_list(uuid) from public,anon;
grant execute on function public.influencer_seller_access_list(uuid) to authenticated;
revoke all on function public.influencer_shop_context(uuid) from public,anon;
grant execute on function public.influencer_shop_context(uuid) to authenticated;
revoke all on function public.influencer_shop_access_adjust(uuid,text,text[],text) from public,anon;
grant execute on function public.influencer_shop_access_adjust(uuid,text,text[],text) to authenticated;
