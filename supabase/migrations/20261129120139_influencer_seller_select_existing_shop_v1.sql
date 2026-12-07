create or replace function public.influencer_shop_invitation_link_existing(
  p_invitation_id uuid,
  p_shop_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.influencer_shop_invitations%rowtype;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  select lower(email) into v_email from auth.users
  where id=v_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirmez votre adresse e-mail.'; end if;

  select * into v_inv
  from public.influencer_shop_invitations
  where id=p_invitation_id and accepted_by=v_user
  for update;
  if v_inv.id is null or v_inv.email_normalized<>v_email
     or v_inv.status not in ('accepted','shop_created') then
    raise exception 'Invitation acceptee introuvable.';
  end if;
  if v_inv.status='shop_created' then
    if v_inv.shop_id=p_shop_id then return true; end if;
    raise exception 'Cette invitation est deja rattachee a une autre boutique.';
  end if;
  if not exists(select 1 from public.shops where id=p_shop_id and owner_id=v_user) then
    raise exception 'Cette boutique ne vous appartient pas.';
  end if;
  if exists (
    select 1 from public.influencer_shop_access_requests
    where invitation_id=v_inv.id and status in ('pending','approved')
  ) then
    raise exception 'Une demande existe deja pour cette invitation.';
  end if;
  update public.influencer_shop_invitations
  set status='shop_created',shop_id=p_shop_id,updated_at=now()
  where id=v_inv.id;
  return true;
end;
$$;
revoke all on function public.influencer_shop_invitation_link_existing(uuid,uuid) from public,anon;
grant execute on function public.influencer_shop_invitation_link_existing(uuid,uuid) to authenticated;
