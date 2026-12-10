-- Close direct public image uploads. All unpublished product/shop images must use private media-staging.
drop policy if exists "fichiers: envoi dans son dossier" on storage.objects;
create policy "fichiers: envoi dans son dossier"
on storage.objects for insert to authenticated
with check (
  bucket_id='product-videos'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists media_staging_owner_read on storage.objects;
create policy media_staging_owner_read on storage.objects
for select to authenticated
using (
  bucket_id='media-staging' and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or public.is_owner() or public.is_moderator()
    or exists(
      select 1 from public.media_assets m
      where m.bucket='media-staging' and m.storage_path=name
        and (public.owns_shop(m.shop_id)
          or private.influencer_shop_has_permission(m.shop_id,'media.manage'))
    )
  )
);

revoke all on function public.storage_review(uuid,text,text) from public,anon,authenticated;
grant execute on function public.storage_review(uuid,text,text) to service_role;
