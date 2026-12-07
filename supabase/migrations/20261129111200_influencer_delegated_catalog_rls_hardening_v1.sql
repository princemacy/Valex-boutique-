-- Products: separate anonymous storefront visibility from authenticated owner/delegate editing.
drop policy if exists "produits: lecture" on public.products;
drop policy if exists "produits: création" on public.products;
drop policy if exists "produits: modif" on public.products;
drop policy if exists "produits: suppression" on public.products;
drop policy if exists influencer_products_select on public.products;
drop policy if exists influencer_products_insert on public.products;
drop policy if exists influencer_products_update on public.products;
drop policy if exists influencer_products_delete on public.products;

create policy products_public_read on public.products
for select to anon
using (status='published'::product_status and shop_is_public(shop_id));

create policy products_authenticated_read on public.products
for select to authenticated
using (
  (status='published'::product_status and shop_is_public(shop_id))
  or owns_shop(shop_id)
  or is_admin()
  or private.influencer_shop_has_permission(shop_id,'products.read')
);

create policy products_create_owner_or_delegate on public.products
for insert to authenticated
with check (
  owns_shop(shop_id)
  or is_admin()
  or private.influencer_shop_has_permission(shop_id,'products.create')
);

create policy products_update_owner_or_delegate on public.products
for update to authenticated
using (
  owns_shop(shop_id)
  or is_admin()
  or private.influencer_shop_has_permission(shop_id,'products.update')
)
with check (
  owns_shop(shop_id)
  or is_admin()
  or private.influencer_shop_has_permission(shop_id,'products.update')
);

create policy products_delete_owner_or_delegate on public.products
for delete to authenticated
using (
  owns_shop(shop_id)
  or is_admin()
  or private.influencer_shop_has_permission(shop_id,'products.delete')
);

-- Product images: no public writes; authenticated owners and explicitly delegated media editors only.
drop policy if exists "images: lecture" on public.product_images;
drop policy if exists "images: écriture" on public.product_images;
drop policy if exists influencer_product_images_manage on public.product_images;

create policy product_images_public_read on public.product_images
for select to anon using (product_visible(product_id));
create policy product_images_authenticated_read on public.product_images
for select to authenticated
using (
  product_visible(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);
create policy product_images_insert_owner_or_delegate on public.product_images
for insert to authenticated
with check (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);
create policy product_images_update_owner_or_delegate on public.product_images
for update to authenticated
using (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
)
with check (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);
create policy product_images_delete_owner_or_delegate on public.product_images
for delete to authenticated
using (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);

-- Product variants: independent read/create/update/delete permissions.
drop policy if exists "variantes: lecture" on public.product_variants;
drop policy if exists "variantes: écriture" on public.product_variants;
drop policy if exists influencer_product_variants_manage on public.product_variants;
drop policy if exists influencer_product_variants_select on public.product_variants;

create policy product_variants_public_read on public.product_variants
for select to anon using (product_visible(product_id));
create policy product_variants_authenticated_read on public.product_variants
for select to authenticated
using (
  product_visible(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.read')
  )
);
create policy product_variants_insert_owner_or_delegate on public.product_variants
for insert to authenticated
with check (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.create')
  )
);
create policy product_variants_update_owner_or_delegate on public.product_variants
for update to authenticated
using (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
)
with check (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
);
create policy product_variants_delete_owner_or_delegate on public.product_variants
for delete to authenticated
using (
  owns_product(product_id)
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.delete')
  )
);

drop policy if exists "vues: propriétaire ou admin" on public.product_view_days;
drop policy if exists influencer_product_views_read on public.product_view_days;
create policy product_view_days_owner_admin_or_delegate on public.product_view_days
for select to authenticated
using (
  owns_product(product_id)
  or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_view_days.product_id
      and private.influencer_shop_has_permission(p.shop_id,'metrics.views')
  )
);

-- Cover all remaining foreign keys used by joins, revocation and audit queries.
create index if not exists influencer_applications_reviewed_by_idx
  on public.influencer_applications(reviewed_by) where reviewed_by is not null;
create index if not exists influencer_commission_debts_commission_idx
  on public.influencer_commission_debts(commission_id);
create index if not exists influencer_commissions_attribution_idx
  on public.influencer_commissions(attribution_id);
create index if not exists influencer_commissions_ledger_tx_idx
  on public.influencer_commissions(ledger_tx_id) where ledger_tx_id is not null;
create index if not exists influencer_commissions_reversal_tx_idx
  on public.influencer_commissions(reversal_tx_id) where reversal_tx_id is not null;
create index if not exists influencer_commissions_seller_idx
  on public.influencer_commissions(seller_id,created_at desc);
create index if not exists influencer_group_members_invited_by_idx
  on public.influencer_group_members(invited_by);
create index if not exists influencer_groups_owner_idx
  on public.influencer_groups(owner_id,created_at desc);
create index if not exists influencer_shop_access_granted_by_idx
  on public.influencer_shop_access(granted_by);
create index if not exists influencer_shop_access_revoked_by_idx
  on public.influencer_shop_access(revoked_by) where revoked_by is not null;
create index if not exists influencer_shop_access_seller_idx
  on public.influencer_shop_access(seller_id,status);
create index if not exists influencer_shop_access_requests_invitation_idx
  on public.influencer_shop_access_requests(invitation_id);
create index if not exists influencer_shop_access_requests_shop_idx
  on public.influencer_shop_access_requests(shop_id,status);
create index if not exists influencer_shop_attributions_invitation_idx
  on public.influencer_shop_attributions(invitation_id);
create index if not exists influencer_shop_attributions_seller_idx
  on public.influencer_shop_attributions(seller_id,starts_at desc);
create index if not exists influencer_shop_invitations_accepted_by_idx
  on public.influencer_shop_invitations(accepted_by) where accepted_by is not null;
create index if not exists influencer_shop_invitations_shop_idx
  on public.influencer_shop_invitations(shop_id) where shop_id is not null;
