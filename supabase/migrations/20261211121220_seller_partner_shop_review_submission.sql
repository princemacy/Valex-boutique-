-- Let the shop owner resubmit a rejected boutique for VAlex moderation.
-- This never approves or publicly publishes the shop; moderation remains authoritative.
create or replace function public.seller_partner_shop_submit_for_review(p_shop_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_user uuid := (select auth.uid());
  v_shop public.shops%rowtype;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;

  select * into v_shop
  from public.shops
  where id = p_shop_id and owner_id = v_user
  for update;

  if not found then raise exception 'Boutique introuvable ou accès refusé.'; end if;
  if v_shop.status = 'approved' then
    raise exception 'Cette boutique est déjà approuvée. Utilisez la gestion de votre boutique pour la consulter.';
  end if;
  if v_shop.status <> 'rejected' then
    raise exception 'Cette boutique est déjà en attente de validation ou ne peut pas être soumise.';
  end if;
  if coalesce(trim(v_shop.name), '') = ''
     or coalesce(trim(v_shop.activity), '') = ''
     or coalesce(trim(v_shop.department), '') = ''
     or coalesce(trim(v_shop.city), '') = ''
     or coalesce(trim(v_shop.phone), '') !~ '^[0-9]{8}$' then
    raise exception 'Complétez le nom, l’activité, le département, la ville et le numéro de téléphone avant de renvoyer la boutique.';
  end if;

  perform private.take_limit('seller_partner_shop_review', 5, interval '1 hour');

  update public.shops
  set status = 'pending',
      is_active = true,
      rejected_reason = null,
      approved_at = null,
      is_verified = false
  where id = p_shop_id and owner_id = v_user;

  return found;
end;
$function$;

revoke all on function public.seller_partner_shop_submit_for_review(uuid) from public;
revoke all on function public.seller_partner_shop_submit_for_review(uuid) from anon;
grant execute on function public.seller_partner_shop_submit_for_review(uuid) to authenticated;

comment on function public.seller_partner_shop_submit_for_review(uuid) is
'Owner-only resubmission of a rejected shop to pending moderation; never approves or directly publishes the shop.';
