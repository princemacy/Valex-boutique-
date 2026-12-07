drop policy if exists product_images_insert_owner_or_delegate on public.product_images;
create policy product_images_insert_owner_or_delegate on public.product_images
for insert to authenticated
with check (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);
drop policy if exists product_images_update_owner_or_delegate on public.product_images;
create policy product_images_update_owner_or_delegate on public.product_images
for update to authenticated
using (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
)
with check (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);
drop policy if exists product_images_delete_owner_or_delegate on public.product_images;
create policy product_images_delete_owner_or_delegate on public.product_images
for delete to authenticated
using (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);

drop policy if exists product_variants_insert_owner_or_delegate on public.product_variants;
create policy product_variants_insert_owner_or_delegate on public.product_variants
for insert to authenticated
with check (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.create')
  )
);
drop policy if exists product_variants_update_owner_or_delegate on public.product_variants;
create policy product_variants_update_owner_or_delegate on public.product_variants
for update to authenticated
using (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
)
with check (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.update')
  )
);
drop policy if exists product_variants_delete_owner_or_delegate on public.product_variants;
create policy product_variants_delete_owner_or_delegate on public.product_variants
for delete to authenticated
using (
  owns_product(product_id) or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.delete')
  )
);
