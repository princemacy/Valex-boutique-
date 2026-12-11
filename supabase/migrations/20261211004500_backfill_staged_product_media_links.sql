-- Repair legacy staged media rows whose product_images reference was created
-- before the media-attachment RPC was available. Only unambiguous same-shop links
-- are backfilled; unreferenced or multiply-referenced assets are left untouched.
UPDATE public.media_assets m
   SET product_id = (
     SELECT (array_agg(DISTINCT pi.product_id))[1]
       FROM public.product_images pi
       JOIN public.products p ON p.id = pi.product_id
      WHERE pi.storage_path = m.storage_path
        AND p.shop_id = m.shop_id
   )
 WHERE m.product_id IS NULL
   AND m.bucket = 'media-staging'
   AND m.kind = 'image'
   AND m.status IN ('pending', 'quarantined')
   AND m.deleted_at IS NULL
   AND (
     SELECT count(DISTINCT pi.product_id)
       FROM public.product_images pi
       JOIN public.products p ON p.id = pi.product_id
      WHERE pi.storage_path = m.storage_path
        AND p.shop_id = m.shop_id
   ) = 1;
