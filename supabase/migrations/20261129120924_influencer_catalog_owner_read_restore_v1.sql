drop policy if exists product_images_authenticated_read on public.product_images;
create policy product_images_authenticated_read on public.product_images
for select to authenticated
using (
  product_visible(product_id)
  or owns_product(product_id)
  or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_images.product_id
      and private.influencer_shop_has_permission(p.shop_id,'media.manage')
  )
);

drop policy if exists product_variants_authenticated_read on public.product_variants;
create policy product_variants_authenticated_read on public.product_variants
for select to authenticated
using (
  product_visible(product_id)
  or owns_product(product_id)
  or is_admin()
  or exists (
    select 1 from public.products p
    where p.id=product_variants.product_id
      and private.influencer_shop_has_permission(p.shop_id,'products.read')
  )
);
