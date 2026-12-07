create table if not exists public.influencer_client_invitations (
  id uuid primary key default gen_random_uuid(),
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  email_normalized text not null,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending','accepted','expired','cancelled')),
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(id) on delete restrict,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email_normalized=lower(trim(email_normalized))),
  check (email_normalized ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);
create index if not exists influencer_client_invites_owner_idx
  on public.influencer_client_invitations(influencer_id,created_at desc);
create index if not exists influencer_client_invites_email_idx
  on public.influencer_client_invitations(email_normalized,status);
alter table public.influencer_client_invitations enable row level security;
revoke all on public.influencer_client_invitations from anon,authenticated;
grant select on public.influencer_client_invitations to authenticated;
drop policy if exists influencer_client_invites_participant_read on public.influencer_client_invitations;
create policy influencer_client_invites_participant_read
on public.influencer_client_invitations
for select to authenticated
using (
  influencer_id=(select auth.uid())
  or accepted_by=(select auth.uid())
  or (select public.is_admin())
);

create or replace function public.influencer_client_invite_create(p_email text)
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
  v_expiry timestamptz:=now()+interval '7 days';
  v_code text;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists(select 1 from public.influencer_applications where user_id=v_user and status='verified') then
    raise exception 'Influenceur non verifie.';
  end if;
  if v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide.';
  end if;
  if exists(select 1 from auth.users where id=v_user and lower(email)=v_email) then
    raise exception 'Vous ne pouvez pas vous inviter vous-meme.';
  end if;
  select code into v_code from public.influencer_referral_codes
  where user_id=v_user and active;
  if v_code is null then raise exception 'Code de parrainage indisponible.'; end if;

  perform private.take_limit('influencer_client_invite',10,interval '1 hour');
  update public.influencer_client_invitations
  set status='cancelled',updated_at=now()
  where influencer_id=v_user and email_normalized=v_email and status='pending' and expires_at>now();

  v_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.influencer_client_invitations(
    influencer_id,email_normalized,token_hash,expires_at
  ) values (
    v_user,v_email,encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),v_expiry
  ) returning id into v_id;

  return jsonb_build_object(
    'invitation_id',v_id,'token',v_token,'email',v_email,'expires_at',v_expiry
  );
end;
$$;
revoke all on function public.influencer_client_invite_create(text) from public,anon;
grant execute on function public.influencer_client_invite_create(text) to authenticated;

create or replace function public.influencer_client_invitation_accept(p_token text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid:=auth.uid();
  v_email text;
  v_created timestamptz;
  v_hash text;
  v_inv public.influencer_client_invitations%rowtype;
  v_code text;
  v_attr uuid;
begin
  if v_user is null then raise exception 'Connectez-vous ou creez votre compte pour accepter.'; end if;
  select lower(email),email_confirmed_at is not null into v_email,v_created
  from auth.users where id=v_user;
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
    select id into v_attr from public.influencer_client_attributions
    where client_user_id=v_user;
    return v_attr;
  end if;
  if v_inv.status<>'pending' or v_inv.expires_at<=now() then
    raise exception 'Invitation expiree ou deja utilisee.';
  end if;
  if v_inv.email_normalized<>v_email then
    raise exception 'Connectez-vous avec l adresse qui a recu le lien.';
  end if;
  if not exists(
    select 1 from public.profiles
    where id=v_user and role='buyer' and not is_blocked
  ) then raise exception 'Ce parcours est reserve aux comptes clients.'; end if;
  if exists(select 1 from public.influencer_client_attributions where client_user_id=v_user) then
    raise exception 'Ce compte possede deja un parrain.';
  end if;

  select code into v_code from public.influencer_referral_codes
  where user_id=v_inv.influencer_id and active;
  if v_code is null or not exists(
    select 1 from public.influencer_applications
    where user_id=v_inv.influencer_id and status='verified'
  ) then raise exception 'Le code de ce parrain n est plus actif.'; end if;

  insert into public.influencer_client_attributions(
    influencer_id,client_user_id,referral_code,source
  ) values(
    v_inv.influencer_id,v_user,v_code,'email_invitation'
  ) returning id into v_attr;

  update public.influencer_client_invitations
  set status='accepted',accepted_by=v_user,accepted_at=now(),updated_at=now()
  where id=v_inv.id;
  return v_attr;
end;
$$;
revoke all on function public.influencer_client_invitation_accept(text) from public,anon;
grant execute on function public.influencer_client_invitation_accept(text) to authenticated;
