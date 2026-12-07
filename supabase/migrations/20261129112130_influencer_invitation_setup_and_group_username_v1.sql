create or replace function public.influencer_shop_invitation_complete_setup(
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
  v_inv public.influencer_shop_invitations%rowtype;
  v_email text;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  select lower(email) into v_email from auth.users where id=v_user;
  if v_email is null then raise exception 'Adresse e-mail introuvable.'; end if;

  select * into v_inv
  from public.influencer_shop_invitations
  where id=p_invitation_id
  for update;
  if v_inv.id is null or v_inv.status<>'accepted'
     or v_inv.accepted_by<>v_user
     or v_inv.email_normalized<>v_email
     or v_inv.expires_at<=now() then
    raise exception 'Invitation acceptee introuvable ou expiree.';
  end if;
  if not exists (
    select 1 from public.shops where id=p_shop_id and owner_id=v_user
  ) then raise exception 'La boutique ne vous appartient pas.'; end if;

  update public.influencer_shop_invitations
  set status='shop_created',shop_id=p_shop_id,updated_at=now()
  where id=v_inv.id;
  return true;
end;
$$;
revoke all on function public.influencer_shop_invitation_complete_setup(uuid,uuid) from public,anon;
grant execute on function public.influencer_shop_invitation_complete_setup(uuid,uuid) to authenticated;

create or replace function public.influencer_group_invite_by_username(
  p_group_id uuid,
  p_username text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_target uuid;
  v_id uuid;
begin
  if not exists (
    select 1 from public.influencer_groups
    where id=p_group_id and owner_id=v_user and status='active'
  ) then raise exception 'Seul le createur du groupe peut inviter.'; end if;
  select p.id into v_target
  from public.profiles p
  join public.influencer_applications a on a.user_id=p.id and a.status='verified'
  where p.username=lower(trim(coalesce(p_username,'')))
  limit 1;
  if v_target is null then raise exception 'Influenceur verifie introuvable.'; end if;
  if v_target=v_user then raise exception 'Vous etes deja proprietaire de ce groupe.'; end if;
  insert into public.influencer_group_members(group_id,user_id,invited_by,role,status)
  values(p_group_id,v_target,v_user,'member','invited')
  on conflict(group_id,user_id) do nothing
  returning id into v_id;
  if v_id is null then raise exception 'Cet influenceur est deja invite ou membre.'; end if;
  begin
    perform public.notify_user(
      v_target,'influencer_group_invite','Invitation a un groupe d influenceurs',
      'Un influenceur vous invite a rejoindre un groupe VAlex.',
      'influencer-group:'||p_group_id::text||':'||v_target::text,
      jsonb_build_object('group_id',p_group_id)
    );
  exception when others then null;
  end;
  return v_id;
end;
$$;
revoke all on function public.influencer_group_invite_by_username(uuid,text) from public,anon;
grant execute on function public.influencer_group_invite_by_username(uuid,text) to authenticated;
