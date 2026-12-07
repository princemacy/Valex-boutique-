create or replace function public.influencer_client_invitation_accept(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid:=auth.uid();
  v_email text;
  v_hash text;
  v_inv public.influencer_client_invitations%rowtype;
  v_code text;
  v_attr uuid;
begin
  if v_user is null then raise exception 'Connectez-vous ou creez votre compte pour accepter.'; end if;
  select lower(email) into v_email from auth.users where id=v_user;
  if v_email is null then raise exception 'Adresse e-mail du compte introuvable.'; end if;
  if not exists(select 1 from auth.users where id=v_user and email_confirmed_at is not null) then
    raise exception 'Confirmez votre adresse e-mail avant d accepter.';
  end if;
  if p_token is null or length(trim(p_token))<40 then raise exception 'Invitation invalide.'; end if;
  v_hash:=encode(extensions.digest(convert_to(trim(p_token),'UTF8'),'sha256'),'hex');

  select * into v_inv from public.influencer_client_invitations
  where token_hash=v_hash for update;
  if v_inv.id is null then raise exception 'Invitation introuvable.'; end if;
  if v_inv.status='accepted' and v_inv.accepted_by=v_user then
    select id into v_attr from public.influencer_client_attributions where client_user_id=v_user;
    return v_attr;
  end if;
  if v_inv.status<>'pending' or v_inv.expires_at<=now() then
    raise exception 'Invitation expiree ou deja utilisee.';
  end if;
  if v_inv.email_normalized<>v_email then
    raise exception 'Connectez-vous avec l adresse qui a recu le lien.';
  end if;
  if not exists(select 1 from public.profiles where id=v_user and role='buyer' and not is_blocked) then
    raise exception 'Ce parcours est reserve aux comptes clients.';
  end if;
  if exists(select 1 from public.influencer_client_attributions where client_user_id=v_user) then
    raise exception 'Ce compte possede deja un parrain.';
  end if;
  select code into v_code from public.influencer_referral_codes
  where user_id=v_inv.influencer_id and active;
  if v_code is null or not exists(
    select 1 from public.influencer_applications where user_id=v_inv.influencer_id and status='verified'
  ) then raise exception 'Le code de ce parrain n est plus actif.'; end if;

  insert into public.influencer_client_attributions(
    influencer_id,client_user_id,referral_code,source
  ) values(v_inv.influencer_id,v_user,v_code,'email_invitation')
  returning id into v_attr;

  update public.influencer_client_invitations
  set status='accepted',accepted_by=v_user,accepted_at=now(),updated_at=now()
  where id=v_inv.id;
  return v_attr;
end;
$$;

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
