-- Ensure creation, deletion and media management also have the edit capability
-- because VAlex's existing product editor uses the same permission boundary for
-- initial variant pricing/stock and product-photo management.
create or replace function public.seller_partner_permissions_set(p_agreement_id uuid, p_permissions text[])
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $function$
declare
  v_user uuid := (select auth.uid());
  v_allowed text[] := array[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name',
    'shop.content.update'
  ];
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if p_permissions is null or not (p_permissions <@ v_allowed) then
    raise exception 'Permissions invalides.';
  end if;
  if (
    'products.create' = any(p_permissions)
    or 'products.update' = any(p_permissions)
    or 'products.delete' = any(p_permissions)
    or 'media.manage' = any(p_permissions)
  ) and not ('products.read' = any(p_permissions)) then
    raise exception 'La consultation du catalogue est requise pour toute opération sur les produits.';
  end if;
  if (
    'products.create' = any(p_permissions)
    or 'products.delete' = any(p_permissions)
    or 'media.manage' = any(p_permissions)
  ) and not ('products.update' = any(p_permissions)) then
    raise exception 'La modification du catalogue est requise pour créer, supprimer ou gérer les photos des produits.';
  end if;
  if 'orders.customer_name' = any(p_permissions) and not ('orders.read' = any(p_permissions)) then
    raise exception 'La consultation des commandes est requise avant l’accès au nom du client.';
  end if;

  update public.seller_partner_agreements
  set permissions=p_permissions, permissions_updated_at=now(), updated_at=now()
  where id=p_agreement_id and seller_id=v_user and status='active'
    and starts_at<=now() and ends_at>now()
    and exists(select 1 from public.shops s where s.id=shop_id and s.owner_id=v_user);
  return found;
end;
$function$;

comment on function public.seller_partner_permissions_set(uuid,text[]) is
'Owner-only permission update with server-enforced dependencies: product create/delete/media require edit and read. Rights are scoped to one active shop contract.';
