-- A staging upload must have a quota claim/media_assets row first.
-- This prevents direct authenticated Storage uploads from bypassing quotas and the media ledger.
drop policy if exists media_staging_owner_insert on storage.objects;
create policy media_staging_owner_insert on storage.objects
for insert to authenticated
with check (
  bucket_id='media-staging'
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and public.storage_path_allowed('media-staging', name)
  and exists (
    select 1
    from public.media_assets m
    where m.bucket='media-staging'
      and m.storage_path=name
      and m.uploaded_by=(select auth.uid())
      and m.status='pending'
      and m.deleted_at is null
      and (
        public.owns_shop(m.shop_id)
        or public.is_owner()
        or public.is_moderator()
        or private.influencer_shop_has_permission(m.shop_id,'media.manage')
      )
  )
);
