-- Lien d'achat du fournisseur, visible seulement par le propriétaire de la boutique.
-- La table private.product_sources reste fermée : on passe par cette fonction.
create or replace function public.my_import_sources()
returns table(product_id uuid, source_url text, source_seller text, source_variant text,
  ships_from text, purchase_price_usd_cents bigint, checked_at timestamptz)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select s.product_id, s.source_url, s.source_seller, s.source_variant,
    s.ships_from, s.purchase_price_usd_cents, s.checked_at
  from private.product_sources s
  join public.products p on p.id = s.product_id
  join public.shops b on b.id = p.shop_id
  where b.owner_id = auth.uid()
$$;
revoke all on function public.my_import_sources() from public, anon;
grant execute on function public.my_import_sources() to authenticated;
