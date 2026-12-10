-- Prevent authenticated users from overwriting or deleting already-published product/shop images.
-- New product/shop images must go through private media-staging and AAL2 moderation.
-- Keep the existing video management workflow intact.
drop policy if exists "fichiers: modif dans son dossier" on storage.objects;
create policy "fichiers: modif dans son dossier"
on storage.objects for update to authenticated
using (
  bucket_id='product-videos'
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or is_admin()
    or exists (
      select 1 from public.media_assets m
      where m.bucket=objects.bucket_id
        and m.storage_path=objects.name
        and public.owns_shop(m.shop_id)
    )
  )
)
with check (
  bucket_id='product-videos'
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or is_admin()
    or exists (
      select 1 from public.media_assets m
      where m.bucket=objects.bucket_id
        and m.storage_path=objects.name
        and public.owns_shop(m.shop_id)
    )
  )
);

drop policy if exists "fichiers: suppression dans son dossier" on storage.objects;
create policy "fichiers: suppression dans son dossier"
on storage.objects for delete to authenticated
using (
  bucket_id='product-videos'
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or is_admin()
    or exists (
      select 1 from public.media_assets m
      where m.bucket=objects.bucket_id
        and m.storage_path=objects.name
        and public.owns_shop(m.shop_id)
    )
  )
);
