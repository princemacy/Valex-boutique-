create table if not exists public.influencer_client_attributions (
  id uuid primary key default gen_random_uuid(),
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  client_user_id uuid not null unique references public.profiles(id) on delete restrict,
  referral_code text not null references public.influencer_referral_codes(code) on update restrict on delete restrict,
  attributed_at timestamptz not null default now(),
  source text not null default 'share_link'
    check (source in ('share_link','manual_code','email_invitation')),
  created_at timestamptz not null default now(),
  check (influencer_id <> client_user_id)
);
create index if not exists influencer_client_attributions_influencer_idx
  on public.influencer_client_attributions(influencer_id,attributed_at desc);
alter table public.influencer_client_attributions enable row level security;
revoke all on public.influencer_client_attributions from anon,authenticated;
grant select on public.influencer_client_attributions to authenticated;
drop policy if exists influencer_client_attributions_participant_read on public.influencer_client_attributions;
create policy influencer_client_attributions_participant_read
on public.influencer_client_attributions
for select to authenticated
using (
  influencer_id=(select auth.uid())
  or client_user_id=(select auth.uid())
  or (select public.is_admin())
);

create or replace function public.influencer_client_referral_attach(
  p_code text,
  p_source text default 'share_link'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_client uuid := auth.uid();
  v_influencer uuid;
  v_code text := upper(trim(coalesce(p_code,'')));
  v_created timestamptz;
  v_existing public.influencer_client_attributions%rowtype;
  v_id uuid;
begin
  if v_client is null then raise exception 'Connectez-vous pour enregistrer le parrainage.'; end if;
  if v_code !~ '^[A-Z0-9]{8,16}$' then raise exception 'Code influenceur invalide.'; end if;
  if p_source not in ('share_link','manual_code','email_invitation') then
    raise exception 'Source de parrainage invalide.';
  end if;
  select created_at into v_created from auth.users where id=v_client;
  if v_created is null or v_created < now()-interval '7 days' then
    raise exception 'Le parrainage doit etre rattache pendant les 7 jours suivant la creation du compte.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id=v_client and role='buyer' and not is_blocked
  ) then
    raise exception 'Ce parcours est reserve aux nouveaux comptes clients.';
  end if;

  select c.user_id into v_influencer
  from public.influencer_referral_codes c
  join public.influencer_applications a on a.user_id=c.user_id
  where c.code=v_code and c.active and a.status='verified';
  if v_influencer is null then raise exception 'Code influenceur invalide ou inactif.'; end if;
  if v_influencer=v_client then raise exception 'Vous ne pouvez pas utiliser votre propre code.'; end if;

  select * into v_existing from public.influencer_client_attributions
  where client_user_id=v_client for update;
  if v_existing.id is not null then
    if v_existing.influencer_id=v_influencer then return v_existing.id; end if;
    raise exception 'Ce compte est deja rattache a un parrain.';
  end if;

  insert into public.influencer_client_attributions(
    influencer_id,client_user_id,referral_code,source
  ) values (v_influencer,v_client,v_code,p_source)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.influencer_client_referral_attach(text,text) from public,anon;
grant execute on function public.influencer_client_referral_attach(text,text) to authenticated;

create or replace function public.influencer_access_request_details(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_req public.influencer_shop_access_requests%rowtype;
  v_app public.influencer_applications%rowtype;
  v_social jsonb;
begin
  select * into v_req
  from public.influencer_shop_access_requests
  where id=p_request_id and seller_id=(select auth.uid()) and status='pending';
  if v_req.id is null then
    raise exception 'Demande introuvable ou deja traitee.';
  end if;
  if not exists (
    select 1 from public.shops
    where id=v_req.shop_id and owner_id=(select auth.uid())
  ) then raise exception 'Acces refuse.'; end if;

  select * into v_app from public.influencer_applications
  where user_id=v_req.influencer_id and status='verified';
  if v_app.id is null then raise exception 'Profil influenceur indisponible.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'platform',platform,
    'handle',handle,
    'profile_url',profile_url,
    'follower_count',follower_count,
    'verification_status',verification_status,
    'verification_method',verification_method
  ) order by platform),'[]'::jsonb)
  into v_social
  from public.influencer_social_accounts
  where user_id=v_req.influencer_id;

  return jsonb_build_object(
    'influencer',jsonb_build_object(
      'public_name',v_app.public_name,
      'bio',v_app.bio,
      'content_categories',v_app.content_categories,
      'audience_country',v_app.audience_country,
      'audience_languages',v_app.audience_languages,
      'audience_size_estimate',v_app.audience_size_estimate,
      'social_accounts',v_social
    ),
    'shop_id',v_req.shop_id,
    'requested_access_level',v_req.requested_access_level,
    'requested_permissions',v_req.requested_permissions,
    'created_at',v_req.created_at
  );
end;
$$;
revoke all on function public.influencer_access_request_details(uuid) from public,anon;
grant execute on function public.influencer_access_request_details(uuid) to authenticated;

create or replace function public.influencer_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=v_user and status='verified'
  ) then raise exception 'Espace reserve aux influenceurs verifies.'; end if;

  select jsonb_build_object(
    'client_referrals',(
      select count(*) from public.influencer_client_attributions
      where influencer_id=v_user
    ),
    'seller_invitations_sent',(
      select count(*) from public.influencer_shop_invitations
      where influencer_id=v_user
    ),
    'seller_invitations_pending',(
      select count(*) from public.influencer_shop_invitations
      where influencer_id=v_user and status='pending' and expires_at>now()
    ),
    'seller_shops_authorized',(
      select count(*) from public.influencer_shop_access
      where influencer_id=v_user and status='active'
    ),
    'authorized_shops',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'shop_id',s.id,'shop_name',s.name,'shop_slug',s.slug,
        'access_level',a.access_level,'permissions',a.permissions,
        'granted_at',a.granted_at
      ) order by a.granted_at desc),'[]'::jsonb)
      from public.influencer_shop_access a
      join public.shops s on s.id=a.shop_id
      where a.influencer_id=v_user and a.status='active'
    ),
    'attributed_orders',(
      select count(*) from public.influencer_commissions
      where influencer_id=v_user
    ),
    'views_visible',(
      select coalesce(sum(p.views),0)
      from public.influencer_shop_access a
      join public.products p on p.shop_id=a.shop_id
      where a.influencer_id=v_user and a.status='active'
        and 'metrics.views'=any(a.permissions)
    ),
    'commission_pending_cents',(
      select coalesce(sum(amount_cents-reversed_cents-offset_cents),0)
      from public.influencer_commissions
      where influencer_id=v_user and status='pending'
    ),
    'commission_available_cents',(
      select coalesce(sum(amount_cents-reversed_cents-offset_cents),0)
      from public.influencer_commissions
      where influencer_id=v_user and status='available'
    ),
    'commission_paid_cents',(
      select coalesce(sum(amount_cents-reversed_cents-offset_cents),0)
      from public.influencer_commissions
      where influencer_id=v_user and status='paid'
    )
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.influencer_dashboard_summary() from public,anon;
grant execute on function public.influencer_dashboard_summary() to authenticated;

create or replace function public.influencer_my_groups()
returns table(
  group_id uuid,
  group_name text,
  group_description text,
  group_role text,
  membership_status text,
  member_count bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  select g.id,g.name,g.description,gm.role,gm.status,
    (select count(*) from public.influencer_group_members m
     where m.group_id=g.id and m.status='active')
  from public.influencer_group_members gm
  join public.influencer_groups g on g.id=gm.group_id
  where gm.user_id=(select auth.uid())
  order by gm.created_at desc;
$$;
revoke all on function public.influencer_my_groups() from public,anon;
grant execute on function public.influencer_my_groups() to authenticated;
