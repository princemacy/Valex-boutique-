create or replace function private.influencer_shop_has_permission(p_shop uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  select exists (
    select 1
    from public.influencer_shop_access a
    join public.influencer_applications i on i.user_id = a.influencer_id
    where a.shop_id = p_shop
      and a.influencer_id = (select auth.uid())
      and a.status = 'active'
      and i.status = 'verified'
      and p_permission = any(a.permissions)
  );
$$;
revoke all on function private.influencer_shop_has_permission(uuid,text) from public, anon;
grant execute on function private.influencer_shop_has_permission(uuid,text) to authenticated;

create or replace function public.influencer_application_save(
  p_full_name text,
  p_public_name text,
  p_bio text default null,
  p_content_categories text[] default '{}'::text[],
  p_audience_country text default null,
  p_audience_languages text[] default '{}'::text[],
  p_audience_size_estimate bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_id uuid;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if length(trim(coalesce(p_full_name,''))) not between 2 and 160
     or length(trim(coalesce(p_public_name,''))) not between 2 and 100 then
    raise exception 'Nom et nom public requis.';
  end if;
  if length(coalesce(p_bio,'')) > 3000
     or cardinality(coalesce(p_content_categories,'{}'::text[])) > 30
     or cardinality(coalesce(p_audience_languages,'{}'::text[])) > 10
     or (p_audience_size_estimate is not null and p_audience_size_estimate < 0) then
    raise exception 'Certaines informations depassent les limites autorisees.';
  end if;

  select status into v_status
  from public.influencer_applications
  where user_id = v_user
  for update;

  if found and v_status not in ('draft','rejected') then
    raise exception 'Cette candidature est deja soumise ou verifiee.';
  end if;

  insert into public.influencer_applications(
    user_id,full_name,public_name,bio,content_categories,
    audience_country,audience_languages,audience_size_estimate,status,
    submitted_at,reviewed_by,reviewed_at,review_note,updated_at
  )
  values (
    v_user,trim(p_full_name),trim(p_public_name),nullif(trim(coalesce(p_bio,'')),''),
    coalesce(p_content_categories,'{}'::text[]),nullif(trim(coalesce(p_audience_country,'')),''),
    coalesce(p_audience_languages,'{}'::text[]),p_audience_size_estimate,'draft',
    null,null,null,null,now()
  )
  on conflict (user_id) do update set
    full_name=excluded.full_name,
    public_name=excluded.public_name,
    bio=excluded.bio,
    content_categories=excluded.content_categories,
    audience_country=excluded.audience_country,
    audience_languages=excluded.audience_languages,
    audience_size_estimate=excluded.audience_size_estimate,
    status='draft',
    submitted_at=null,
    reviewed_by=null,
    reviewed_at=null,
    review_note=null,
    updated_at=now()
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.influencer_social_account_save(
  p_platform text,
  p_handle text,
  p_profile_url text,
  p_follower_count bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_status text;
  v_id uuid;
  v_platform text := lower(trim(coalesce(p_platform,'')));
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if v_platform not in ('tiktok','youtube','instagram','facebook') then
    raise exception 'Plateforme non prise en charge.';
  end if;
  if length(trim(coalesce(p_handle,''))) not between 1 and 100
     or length(coalesce(p_profile_url,'')) > 500
     or p_profile_url !~* '^https?://'
     or (p_follower_count is not null and p_follower_count < 0) then
    raise exception 'Profil social invalide.';
  end if;
  select status into v_status
  from public.influencer_applications
  where user_id=v_user
  for update;
  if v_status is null or v_status not in ('draft','rejected') then
    raise exception 'Enregistrez une candidature modifiable avant ses profils sociaux.';
  end if;

  insert into public.influencer_social_accounts(
    user_id,platform,handle,profile_url,follower_count,verification_status,
    verification_method,verified_at,platform_user_id,provider_scopes,provider_data,updated_at
  )
  values (
    v_user,v_platform,trim(p_handle),trim(p_profile_url),p_follower_count,'pending',
    null,null,null,'{}'::text[],'{}'::jsonb,now()
  )
  on conflict (user_id,platform) do update set
    handle=excluded.handle,
    profile_url=excluded.profile_url,
    follower_count=excluded.follower_count,
    verification_status='pending',
    verification_method=null,
    verified_at=null,
    platform_user_id=null,
    provider_scopes='{}'::text[],
    provider_data='{}'::jsonb,
    updated_at=now()
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.influencer_application_submit()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists (
    select 1 from public.influencer_social_accounts
    where user_id=v_user and platform in ('tiktok','youtube')
  ) then
    raise exception 'Ajoutez au moins un profil TikTok ou YouTube.';
  end if;
  update public.influencer_applications
  set status='submitted',submitted_at=now(),updated_at=now()
  where user_id=v_user and status in ('draft','rejected')
  returning id into v_id;
  if v_id is null then raise exception 'Candidature introuvable ou deja soumise.'; end if;
  return v_id;
end;
$$;

create or replace function public.admin_influencer_application_decide(
  p_application_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_app public.influencer_applications%rowtype;
  v_code text;
begin
  if not public.is_admin() then raise exception 'Action reservee a l administration.'; end if;
  if p_decision not in ('verified','rejected') then
    raise exception 'Decision inconnue.';
  end if;
  select * into v_app
  from public.influencer_applications
  where id=p_application_id
  for update;
  if v_app.id is null or v_app.status not in ('submitted','under_review','rejected') then
    raise exception 'Candidature introuvable ou non modifiable.';
  end if;
  if p_decision='verified' and not exists (
    select 1 from public.influencer_social_accounts
    where user_id=v_app.user_id and platform in ('tiktok','youtube')
  ) then
    raise exception 'Un profil TikTok ou YouTube est requis.';
  end if;
  update public.influencer_applications
  set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now(),
      review_note=nullif(trim(coalesce(p_note,'')),''),updated_at=now()
  where id=v_app.id;

  if p_decision='verified' then
    if not exists (select 1 from public.influencer_referral_codes where user_id=v_app.user_id) then
      loop
        v_code := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,10));
        exit when not exists (
          select 1 from public.influencer_referral_codes where code=v_code
        );
      end loop;
      insert into public.influencer_referral_codes(user_id,code)
      values (v_app.user_id,v_code);
    end if;
    return jsonb_build_object('status','verified','code_created',true);
  end if;
  return jsonb_build_object('status','rejected','code_created',false);
end;
$$;

create or replace function public.influencer_my_referral_code()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select c.code
  from public.influencer_referral_codes c
  join public.influencer_applications a on a.user_id=c.user_id
  where c.user_id=(select auth.uid())
    and c.active and a.status='verified'
  limit 1;
$$;

create or replace function public.influencer_shop_invite_create(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email,'')));
  v_token text;
  v_id uuid;
  v_expiry timestamptz := now() + interval '7 days';
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=v_user and status='verified'
  ) then raise exception 'Influenceur non verifie.'; end if;
  if v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide.';
  end if;
  if exists (select 1 from auth.users where id=v_user and lower(email)=v_email) then
    raise exception 'Vous ne pouvez pas vous inviter vous-meme.';
  end if;
  perform private.take_limit('influencer_shop_invite',5,interval '1 hour');
  update public.influencer_shop_invitations
  set status='cancelled',updated_at=now()
  where influencer_id=v_user and email_normalized=v_email
    and status='pending' and expires_at>now();

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.influencer_shop_invitations(
    influencer_id,email_normalized,token_hash,expires_at
  ) values (
    v_user,v_email,
    encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
    v_expiry
  ) returning id into v_id;

  return jsonb_build_object(
    'invitation_id',v_id,
    'token',v_token,
    'expires_at',v_expiry,
    'email',v_email
  );
end;
$$;

create or replace function public.influencer_shop_invitation_accept(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.influencer_shop_invitations%rowtype;
  v_hash text;
begin
  if v_user is null then raise exception 'Connectez-vous avec le compte e-mail invite.'; end if;
  select lower(email) into v_email from auth.users where id=v_user;
  if v_email is null then raise exception 'Adresse e-mail du compte introuvable.'; end if;
  if p_token is null or length(trim(p_token)) < 40 then raise exception 'Invitation invalide.'; end if;
  v_hash := encode(extensions.digest(convert_to(trim(p_token),'UTF8'),'sha256'),'hex');
  select * into v_inv
  from public.influencer_shop_invitations
  where token_hash=v_hash
  for update;
  if v_inv.id is null then raise exception 'Invitation introuvable.'; end if;
  if v_inv.status='accepted' and v_inv.accepted_by=v_user then return v_inv.id; end if;
  if v_inv.status<>'pending' or v_inv.expires_at<=now() then
    raise exception 'Invitation expiree ou deja utilisee.';
  end if;
  if v_inv.email_normalized<>v_email then
    raise exception 'Connectez-vous avec l adresse e-mail qui a recu l invitation.';
  end if;
  update public.influencer_shop_invitations
  set status='accepted',accepted_by=v_user,accepted_at=now(),updated_at=now()
  where id=v_inv.id;
  return v_inv.id;
end;
$$;

create or replace function public.influencer_shop_request_access(
  p_invitation_id uuid,
  p_shop_id uuid,
  p_requested_access_level text default 'publisher',
  p_requested_permissions text[] default ARRAY['products.read','products.create','products.update','media.manage','metrics.views']::text[]
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_inv public.influencer_shop_invitations%rowtype;
  v_shop public.shops%rowtype;
  v_id uuid;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=v_user and status='verified'
  ) then raise exception 'Influenceur non verifie.'; end if;
  if p_requested_access_level not in ('publisher','manager','extended')
     or p_requested_permissions is null
     or not ('products.read'=any(p_requested_permissions))
     or not (p_requested_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     or (p_requested_access_level='publisher' and 'orders.read'=any(p_requested_permissions))
     or ('orders.customer_name'=any(p_requested_permissions) and not ('orders.read'=any(p_requested_permissions)))
     or ('shop.content.update'=any(p_requested_permissions) and p_requested_access_level<>'extended') then
    raise exception 'Autorisations demandees invalides.';
  end if;

  select * into v_inv from public.influencer_shop_invitations
  where id=p_invitation_id and influencer_id=v_user
  for update;
  if v_inv.id is null or v_inv.status not in ('accepted','shop_created') then
    raise exception 'Invitation vendeur non acceptee.';
  end if;
  select * into v_shop from public.shops
  where id=p_shop_id
  for update;
  if v_shop.id is null or v_shop.owner_id is distinct from v_inv.accepted_by then
    raise exception 'La boutique ne correspond pas au vendeur invite.';
  end if;
  if v_inv.expires_at<=now() then raise exception 'Invitation expiree.'; end if;
  if exists (
    select 1 from public.influencer_shop_access_requests
    where invitation_id=v_inv.id and status='pending'
  ) then raise exception 'Une demande d acces est deja en attente.'; end if;

  insert into public.influencer_shop_access_requests(
    invitation_id,influencer_id,shop_id,seller_id,
    requested_access_level,requested_permissions
  ) values (
    v_inv.id,v_user,p_shop_id,v_shop.owner_id,
    p_requested_access_level,p_requested_permissions
  ) returning id into v_id;

  update public.influencer_shop_invitations
  set status='shop_created',shop_id=p_shop_id,updated_at=now()
  where id=v_inv.id;
  return v_id;
end;
$$;

create or replace function public.influencer_shop_access_decide(
  p_request_id uuid,
  p_approve boolean,
  p_access_level text default 'publisher',
  p_permissions text[] default ARRAY['products.read','products.create','products.update','media.manage','metrics.views']::text[],
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_req public.influencer_shop_access_requests%rowtype;
  v_shop public.shops%rowtype;
  v_attribution uuid;
  v_access uuid;
  v_start timestamptz := now();
  v_term integer := 365;
  v_rate integer := 200;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  select * into v_req from public.influencer_shop_access_requests
  where id=p_request_id
  for update;
  if v_req.id is null or v_req.status<>'pending' then
    raise exception 'Demande introuvable ou deja traitee.';
  end if;
  select * into v_shop from public.shops
  where id=v_req.shop_id and owner_id=v_user
  for update;
  if v_shop.id is null then raise exception 'Seul le proprietaire peut decider.'; end if;
  if not p_approve then
    update public.influencer_shop_access_requests
    set status='rejected',decided_at=now(),
        decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
    where id=v_req.id;
    return null;
  end if;

  if p_access_level not in ('publisher','manager','extended')
     or p_permissions is null
     or not ('products.read'=any(p_permissions))
     or not (p_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     or not (p_permissions <@ v_req.requested_permissions)
     or (p_access_level='publisher' and ('orders.read'=any(p_permissions) or 'shop.content.update'=any(p_permissions)))
     or (p_access_level='manager' and 'shop.content.update'=any(p_permissions))
     or ('orders.customer_name'=any(p_permissions) and not ('orders.read'=any(p_permissions))) then
    raise exception 'Les droits accordes doivent etre un sous-ensemble des droits demandes et du niveau choisi.';
  end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=v_req.influencer_id and status='verified'
  ) then raise exception 'Le compte influenceur n est plus verifie.'; end if;
  if not exists (
    select 1 from public.influencer_shop_invitations
    where id=v_req.invitation_id and accepted_by=v_user
      and influencer_id=v_req.influencer_id
      and status='shop_created'
  ) then raise exception 'Consentement initial du vendeur introuvable.'; end if;

  if exists (
    select 1 from public.influencer_shop_attributions a
    where a.shop_id=v_req.shop_id and a.ends_at>v_start
  ) then
    raise exception 'Cette boutique est deja liee a un influenceur pour une periode garantie.';
  end if;
  if exists (
    select 1 from public.referral_attributions r
    where r.shop_id=v_req.shop_id and r.status='active'
  ) then
    raise exception 'Cette boutique possede deja une attribution de parrainage existante.';
  end if;

  select seller_commission_rate_bps,seller_commission_term_days
  into v_rate,v_term
  from public.influencer_program_config
  where singleton=true;
  v_rate := coalesce(v_rate,200);
  v_term := coalesce(v_term,365);
  if v_rate<>200 or v_term<>365 then
    raise exception 'La configuration contractuelle du programme est invalide.';
  end if;

  insert into public.influencer_shop_attributions(
    shop_id,seller_id,influencer_id,invitation_id,access_request_id,
    commission_rate_bps,starts_at,ends_at,accepted_at
  ) values (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.invitation_id,v_req.id,
    v_rate,v_start,v_start+make_interval(days=>v_term),v_start
  ) returning id into v_attribution;

  insert into public.influencer_shop_access(
    shop_id,seller_id,influencer_id,access_request_id,
    access_level,permissions,status,granted_by
  ) values (
    v_req.shop_id,v_user,v_req.influencer_id,v_req.id,
    p_access_level,p_permissions,'active',v_user
  ) returning id into v_access;

  update public.influencer_shop_access_requests
  set status='approved',decided_at=now(),
      decision_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
  where id=v_req.id;
  update public.influencer_shop_invitations
  set status='authorized',shop_id=v_req.shop_id,updated_at=now()
  where id=v_req.invitation_id;

  return v_access;
end;
$$;

create or replace function public.influencer_shop_access_revoke(
  p_access_id uuid,
  p_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  update public.influencer_shop_access a
  set status='revoked',revoked_by=v_user,revoked_at=now(),
      revocation_note=nullif(left(trim(coalesce(p_note,'')),1000),'')
  where a.id=p_access_id
    and a.seller_id=v_user
    and a.status='active'
    and exists (select 1 from public.shops s where s.id=a.shop_id and s.owner_id=v_user);
  return found;
end;
$$;

create or replace function public.influencer_my_shops()
returns table(
  shop_id uuid,
  shop_name text,
  shop_slug text,
  access_level text,
  permissions text[],
  granted_at timestamptz,
  commission_rate_bps integer,
  commission_ends_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  select a.shop_id,s.name,s.slug,a.access_level,a.permissions,a.granted_at,
         at.commission_rate_bps,at.ends_at
  from public.influencer_shop_access a
  join public.shops s on s.id=a.shop_id
  join public.influencer_applications i on i.user_id=a.influencer_id
  left join lateral (
    select x.commission_rate_bps,x.ends_at
    from public.influencer_shop_attributions x
    where x.shop_id=a.shop_id and x.influencer_id=a.influencer_id
    order by x.starts_at desc limit 1
  ) at on true
  where a.influencer_id=(select auth.uid())
    and a.status='active' and i.status='verified'
  order by a.granted_at desc;
$$;

create or replace function public.influencer_shop_orders(p_shop_id uuid)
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
as $$
begin
  if not private.influencer_shop_has_permission(p_shop_id,'orders.read') then
    raise exception 'Acces aux commandes non autorise.';
  end if;
  return query
  select o.id,o.number,o.status::text,o.created_at,
    case
      when private.influencer_shop_has_permission(p_shop_id,'orders.customer_name')
        then coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),'Client VAlex')
      else 'Client VAlex'
    end,
    coalesce((
      select jsonb_agg(jsonb_build_object('title',oi.title,'quantity',oi.qty) order by oi.id)
      from public.order_items oi where oi.order_id=o.id
    ),'[]'::jsonb)
  from public.orders o
  left join public.profiles p on p.id=o.buyer_id
  where o.shop_id=p_shop_id
  order by o.created_at desc
  limit 200;
end;
$$;

create or replace function public.influencer_shop_views(p_shop_id uuid)
returns table(product_id uuid,product_title text,view_count bigint)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
begin
  if not private.influencer_shop_has_permission(p_shop_id,'metrics.views') then
    raise exception 'Acces aux statistiques non autorise.';
  end if;
  return query
  select p.id,p.title,p.views
  from public.products p
  where p.shop_id=p_shop_id
  order by p.views desc,p.title
  limit 500;
end;
$$;

create or replace function public.influencer_group_create(
  p_name text,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_group uuid;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists(select 1 from public.influencer_applications where user_id=v_user and status='verified') then
    raise exception 'Seuls les influenceurs verifies peuvent creer un groupe.';
  end if;
  insert into public.influencer_groups(owner_id,name,description)
  values(v_user,trim(p_name),nullif(trim(coalesce(p_description,'')),''))
  returning id into v_group;
  insert into public.influencer_group_members(group_id,user_id,invited_by,role,status,decided_at)
  values(v_group,v_user,v_user,'owner','active',now());
  return v_group;
end;
$$;

create or replace function public.influencer_group_invite(
  p_group_id uuid,
  p_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if not exists (
    select 1 from public.influencer_groups
    where id=p_group_id and owner_id=v_user and status='active'
  ) then raise exception 'Seul le createur du groupe peut inviter.'; end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=p_user_id and status='verified'
  ) then raise exception 'Le membre invite doit etre un influenceur verifie.'; end if;
  insert into public.influencer_group_members(group_id,user_id,invited_by,role,status)
  values(p_group_id,p_user_id,v_user,'member','invited')
  on conflict(group_id,user_id) do nothing
  returning id into v_id;
  if v_id is null then raise exception 'Ce membre existe deja dans le groupe.'; end if;
  return v_id;
end;
$$;

create or replace function public.influencer_group_respond(
  p_group_id uuid,
  p_accept boolean
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
begin
  update public.influencer_group_members
  set status=case when p_accept then 'active' else 'declined' end,
      decided_at=now()
  where group_id=p_group_id and user_id=auth.uid() and status='invited'
    and role='member';
  return found;
end;
$$;

-- Product/catalog permissions are granted only while a verified influencer has active seller consent.
drop policy if exists influencer_products_select on public.products;
create policy influencer_products_select on public.products
for select to authenticated
using (private.influencer_shop_has_permission(shop_id,'products.read'));

drop policy if exists influencer_products_insert on public.products;
create policy influencer_products_insert on public.products
for insert to authenticated
with check (private.influencer_shop_has_permission(shop_id,'products.create'));

drop policy if exists influencer_products_update on public.products;
create policy influencer_products_update on public.products
for update to authenticated
using (private.influencer_shop_has_permission(shop_id,'products.update'))
with check (private.influencer_shop_has_permission(shop_id,'products.update'));

drop policy if exists influencer_products_delete on public.products;
create policy influencer_products_delete on public.products
for delete to authenticated
using (private.influencer_shop_has_permission(shop_id,'products.delete'));

drop policy if exists influencer_product_images_manage on public.product_images;
create policy influencer_product_images_manage on public.product_images
for all to authenticated
using (
  exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
)
with check (
  exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);

drop policy if exists influencer_product_variants_manage on public.product_variants;
create policy influencer_product_variants_manage on public.product_variants
for all to authenticated
using (
  exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
)
with check (
  exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
);

drop policy if exists influencer_product_views_read on public.product_view_days;
create policy influencer_product_views_read on public.product_view_days
for select to authenticated
using (
  exists (
    select 1 from public.products p
    where p.id=product_view_days.product_id
      and private.influencer_shop_has_permission(p.shop_id,'metrics.views')
  )
);

-- RPCs require an authenticated caller. No public/anonymous execution.
revoke all on function public.influencer_application_save(text,text,text,text[],text,text[],bigint) from public,anon;
grant execute on function public.influencer_application_save(text,text,text,text[],text,text[],bigint) to authenticated;
revoke all on function public.influencer_social_account_save(text,text,text,bigint) from public,anon;
grant execute on function public.influencer_social_account_save(text,text,text,bigint) to authenticated;
revoke all on function public.influencer_application_submit() from public,anon;
grant execute on function public.influencer_application_submit() to authenticated;
revoke all on function public.admin_influencer_application_decide(uuid,text,text) from public,anon;
grant execute on function public.admin_influencer_application_decide(uuid,text,text) to authenticated;
revoke all on function public.influencer_my_referral_code() from public,anon;
grant execute on function public.influencer_my_referral_code() to authenticated;
revoke all on function public.influencer_shop_invite_create(text) from public,anon;
grant execute on function public.influencer_shop_invite_create(text) to authenticated;
revoke all on function public.influencer_shop_invitation_accept(text) from public,anon;
grant execute on function public.influencer_shop_invitation_accept(text) to authenticated;
revoke all on function public.influencer_shop_request_access(uuid,uuid,text,text[]) from public,anon;
grant execute on function public.influencer_shop_request_access(uuid,uuid,text,text[]) to authenticated;
revoke all on function public.influencer_shop_access_decide(uuid,boolean,text,text[],text) from public,anon;
grant execute on function public.influencer_shop_access_decide(uuid,boolean,text,text[],text) to authenticated;
revoke all on function public.influencer_shop_access_revoke(uuid,text) from public,anon;
grant execute on function public.influencer_shop_access_revoke(uuid,text) to authenticated;
revoke all on function public.influencer_my_shops() from public,anon;
grant execute on function public.influencer_my_shops() to authenticated;
revoke all on function public.influencer_shop_orders(uuid) from public,anon;
grant execute on function public.influencer_shop_orders(uuid) to authenticated;
revoke all on function public.influencer_shop_views(uuid) from public,anon;
grant execute on function public.influencer_shop_views(uuid) to authenticated;
revoke all on function public.influencer_group_create(text,text) from public,anon;
grant execute on function public.influencer_group_create(text,text) to authenticated;
revoke all on function public.influencer_group_invite(uuid,uuid) from public,anon;
grant execute on function public.influencer_group_invite(uuid,uuid) to authenticated;
revoke all on function public.influencer_group_respond(uuid,boolean) from public,anon;
grant execute on function public.influencer_group_respond(uuid,boolean) to authenticated;
