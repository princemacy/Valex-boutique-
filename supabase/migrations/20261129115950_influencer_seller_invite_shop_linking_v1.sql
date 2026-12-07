create or replace function public.create_shop(
  p_name text,
  p_activity text,
  p_description text default null,
  p_department text default null,
  p_city text default null,
  p_phone text default null,
  p_logo_url text default null,
  p_referral_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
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
  if me is null then raise exception 'Connectez-vous pour ouvrir une boutique.'; end if;
  if exists(select 1 from public.shops where owner_id=me) then
    raise exception 'Vous avez deja une boutique.';
  end if;
  if exists(select 1 from public.profiles where id=me and is_blocked) then
    raise exception 'Ce compte est suspendu.';
  end if;
  if length(btrim(coalesce(p_name,'')))<2 then
    raise exception 'Donnez un nom a votre boutique.';
  end if;
  if length(btrim(coalesce(p_activity,'')))<4 then
    raise exception 'Decrivez ce que vous vendez en une phrase.';
  end if;
  if nullif(btrim(coalesce(p_department,'')),'') is null
     or nullif(btrim(coalesce(p_city,'')),'') is null then
    raise exception 'Choisissez un departement et une ville.';
  end if;
  if coalesce(p_phone,'') !~ '^[0-9]{8}$' then
    raise exception 'Le numero affiche doit contenir 8 chiffres.';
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
    btrim(p_department),btrim(p_city),p_phone,p_phone,v_logo
  ) returning id into v_shop;

  if v_code is not null then
    begin
      v_ref:=private.referral_attach(v_shop,me,v_code);
    exception when others then
      v_ref:=null;
      v_ref_error:=sqlerrm;
    end;
  end if;

  -- If exactly one seller invitation was previously accepted, link the new shop to it.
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
$function$;

create or replace function public.influencer_shop_invitation_accept(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid:=auth.uid();
  v_email text;
  v_hash text;
  v_inv public.influencer_shop_invitations%rowtype;
  v_shop_count integer:=0;
  v_shop uuid;
  v_inv_count integer:=0;
begin
  if v_user is null then raise exception 'Connectez-vous avec le compte e-mail invite.'; end if;
  select lower(email) into v_email from auth.users where id=v_user;
  if v_email is null then raise exception 'Adresse e-mail du compte introuvable.'; end if;
  if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
    raise exception 'Confirmez votre adresse e-mail avant d accepter.';
  end if;
  if p_token is null or length(trim(p_token))<40 then raise exception 'Invitation invalide.'; end if;
  v_hash:=encode(extensions.digest(convert_to(trim(p_token),'UTF8'),'sha256'),'hex');
  select * into v_inv from public.influencer_shop_invitations
  where token_hash=v_hash for update;
  if v_inv.id is null then raise exception 'Invitation introuvable.'; end if;
  if v_inv.status='accepted' and v_inv.accepted_by=v_user then
    select count(*),(array_agg(id order by created_at desc))[1]
    into v_shop_count,v_shop from public.shops where owner_id=v_user;
    select count(*) into v_inv_count
    from public.influencer_shop_invitations
    where accepted_by=v_user and status='accepted';
    if v_shop_count=1 and v_inv_count=1 then
      update public.influencer_shop_invitations
      set status='shop_created',shop_id=v_shop,updated_at=now()
      where id=v_inv.id;
    end if;
    return v_inv.id;
  end if;
  if v_inv.status<>'pending' or v_inv.expires_at<=now() then
    raise exception 'Invitation expiree ou deja utilisee.';
  end if;
  if v_inv.email_normalized<>v_email then
    raise exception 'Connectez-vous avec l adresse e-mail qui a recu l invitation.';
  end if;
  update public.influencer_shop_invitations
  set status='accepted',accepted_by=v_user,accepted_at=now(),updated_at=now()
  where id=v_inv.id;

  -- A single existing shop can be linked immediately; no collaborator access is granted here.
  select count(*),(array_agg(id order by created_at desc))[1]
  into v_shop_count,v_shop from public.shops where owner_id=v_user;
  select count(*) into v_inv_count
  from public.influencer_shop_invitations
  where accepted_by=v_user and status in ('accepted','shop_created');
  if v_shop_count=1 and v_inv_count=1 then
    update public.influencer_shop_invitations
    set status='shop_created',shop_id=v_shop,updated_at=now()
    where id=v_inv.id;
  end if;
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
  if not exists(select 1 from public.influencer_applications where user_id=v_user and status='verified') then
    raise exception 'Influenceur non verifie.';
  end if;
  if p_requested_access_level not in ('publisher','manager','extended')
     or p_requested_permissions is null
     or not ('products.read'=any(p_requested_permissions))
     or not (p_requested_permissions <@ ARRAY[
       'products.read','products.create','products.update','products.delete',
       'media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'
     ]::text[])
     or (p_requested_access_level='publisher' and ('orders.read'=any(p_requested_permissions) or 'shop.content.update'=any(p_requested_permissions)))
     or (p_requested_access_level='manager' and 'shop.content.update'=any(p_requested_permissions))
     or ('orders.customer_name'=any(p_requested_permissions) and not ('orders.read'=any(p_requested_permissions))) then
    raise exception 'Autorisations demandees invalides.';
  end if;

  select * into v_inv from public.influencer_shop_invitations
  where id=p_invitation_id and influencer_id=v_user for update;
  if v_inv.id is null or v_inv.status not in ('accepted','shop_created') then
    raise exception 'Invitation vendeur non acceptee.';
  end if;
  select * into v_shop from public.shops where id=p_shop_id for update;
  if v_shop.id is null or v_shop.owner_id is distinct from v_inv.accepted_by then
    raise exception 'La boutique ne correspond pas au vendeur invite.';
  end if;
  if v_inv.status='shop_created' and v_inv.shop_id is not null and v_inv.shop_id<>p_shop_id then
    raise exception 'Cette invitation est deja rattachee a une autre boutique.';
  end if;
  if exists(select 1 from public.influencer_shop_access_requests where invitation_id=v_inv.id and status='pending') then
    raise exception 'Une demande d acces est deja en attente.';
  end if;
  insert into public.influencer_shop_access_requests(
    invitation_id,influencer_id,shop_id,seller_id,requested_access_level,requested_permissions
  ) values (
    v_inv.id,v_user,p_shop_id,v_shop.owner_id,p_requested_access_level,p_requested_permissions
  ) returning id into v_id;

  update public.influencer_shop_invitations
  set status='shop_created',shop_id=p_shop_id,updated_at=now()
  where id=v_inv.id;
  return v_id;
end;
$$;
