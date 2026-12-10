-- A pending or quarantined product/shop image must never have a public bucket.
-- Approved public images remain valid; product videos and private documents are unaffected.
alter table public.media_assets
  add constraint media_assets_pending_images_must_be_private
  check (
    not (
      kind='image'
      and bucket in ('product-images','shop-logos')
      and status in ('pending','quarantined')
    )
  );
