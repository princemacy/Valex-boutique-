alter table public.media_assets
  drop constraint if exists media_assets_bucket_check;
alter table public.media_assets
  add constraint media_assets_bucket_check
  check (bucket = any (array[
    'product-images','product-videos','shop-logos','relay-photos',
    'id-docs','courier-docs','media-staging'
  ]::text[]));
