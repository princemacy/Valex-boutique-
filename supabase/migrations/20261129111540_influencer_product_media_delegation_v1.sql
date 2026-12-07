create or replace function public.storage_claim(
  p_shop uuid,
  p_product uuid,
  p_bucket text,
  p_path text,
  p_mime text,
  p_bytes bigint,
  p_sha256 text default null,
  p_width integer default null,
  p_height integer default null,
  p_duration_seconds integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  pol record;
  v_kind text;
  v_usage record;
  v_total bigint;
  v_media_count int;
  v_id uuid;
  v_today date := current_date;
  v_owner boolean := false;
  v_delegate boolean := false;
begin
  if me is null then
    -- Server-side upload path; caller must have authenticated the owner before calling.
    select owner_id into me from public.shops where id=p_shop;
    if me is null then raise exception 'Boutique introuvable.'; end if;
    v_owner := true;
  else
    v_owner := public.owns_shop(p_shop);
    if not v_owner then
      v_delegate := private.influencer_shop_has_permission(p_shop,'media.manage');
      if not v_delegate or p_bucket<>'product-images' or p_product is null then
        raise exception 'Acces refuse.';
      end if;
    end if;
  end if;

  if p_bucket not in ('product-images','product-videos','shop-logos',
                      'relay-photos','id-docs','courier-docs') then
    raise exception 'Bucket inconnu.';
  end if;
  if not public.storage_path_allowed(p_bucket,p_path) then
    raise exception 'Chemin ou extension interdite.';
  end if;

  if v_delegate and split_part(trim(p_path),'/',1)<>me::text then
    raise exception 'Un influenceur doit televerser dans son propre dossier.';
  end if;

  v_kind := public.storage_mime_kind(p_bucket,p_mime);
  if v_kind is null then raise exception 'Type de fichier refuse.'; end if;
  if p_bytes is null or p_bytes<=0 then raise exception 'Taille de fichier invalide.'; end if;

  select * into pol from public.storage_quota_policies where id='default' and active;
  if pol.id is null then raise exception 'Quotas de stockage indisponibles.'; end if;
  if v_kind='image' and p_bytes>pol.max_image_bytes then
    raise exception 'Image trop volumineuse (maximum % octets).',pol.max_image_bytes;
  elsif v_kind='video' and p_bytes>pol.max_video_bytes then
    raise exception 'Video trop volumineuse (maximum % octets).',pol.max_video_bytes;
  elsif v_kind='doc' and p_bytes>pol.max_doc_bytes then
    raise exception 'Document trop volumineux (maximum % octets).',pol.max_doc_bytes;
  end if;
  if v_kind='video' then
    if p_duration_seconds is null or p_duration_seconds<=0 then
      raise exception 'Duree video requise.';
    end if;
    if p_duration_seconds>pol.max_video_seconds then
      raise exception 'Video trop longue (maximum % secondes).',pol.max_video_seconds;
    end if;
  end if;

  if p_product is not null then
    if not exists(select 1 from public.products where id=p_product and shop_id=p_shop) then
      raise exception 'Produit hors de cette boutique.';
    end if;
  elsif v_delegate then
    raise exception 'Un influenceur ne peut televerser que des images rattachees a un produit.';
  end if;

  perform pg_advisory_xact_lock(hashtext('storage:'||p_shop::text));
  if p_product is not null then
    select count(*) into v_media_count from public.media_assets
    where product_id=p_product and status not in ('rejected','deleted');
    if v_media_count>=pol.max_media_per_product then
      raise exception 'Nombre maximal de medias atteint pour ce produit.';
    end if;
  end if;

  insert into public.storage_usage(shop_id,media_date)
  values(p_shop,v_today) on conflict(shop_id,media_date) do nothing;
  select * into v_usage from public.storage_usage
  where shop_id=p_shop and media_date=v_today for update;

  if v_kind='image' and v_usage.images_count>=pol.max_images_per_day then
    raise exception 'Quota quotidien d images atteint.';
  end if;
  if v_kind='video' and v_usage.videos_count>=pol.max_videos_per_day then
    raise exception 'Quota quotidien de videos atteint.';
  end if;
  select coalesce(sum(bytes_used),0) into v_total
  from public.storage_usage where shop_id=p_shop;
  if v_total+p_bytes>pol.max_shop_bytes then
    raise exception 'Volume maximal de la boutique atteint.';
  end if;

  insert into public.media_assets(
    shop_id,product_id,uploaded_by,bucket,storage_path,mime,bytes,
    kind,sha256,width,height,duration_seconds
  ) values (
    p_shop,p_product,me,p_bucket,trim(p_path),lower(p_mime),p_bytes,
    v_kind,nullif(trim(p_sha256),''),p_width,p_height,p_duration_seconds
  ) returning id into v_id;

  update public.storage_usage
  set images_count=images_count+case when v_kind='image' then 1 else 0 end,
      videos_count=videos_count+case when v_kind='video' then 1 else 0 end,
      bytes_used=bytes_used+p_bytes,
      updated_at=now()
  where shop_id=p_shop and media_date=v_today;

  return v_id;
end;
$$;

create or replace function public.storage_release(
  p_asset uuid,
  p_reason text default null,
  p_status text default 'deleted'
)
returns uuid
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  a record;
  v_day date;
begin
  if p_status not in ('rejected','deleted') then
    raise exception 'Statut de retrait inconnu.';
  end if;
  select * into a from public.media_assets where id=p_asset for update;
  if a.id is null then raise exception 'Media introuvable.'; end if;

  if not (
    public.owns_shop(a.shop_id)
    or public.is_owner()
    or public.is_moderator()
    or private.influencer_shop_has_permission(a.shop_id,'media.manage')
  ) then raise exception 'Acces refuse.'; end if;

  if a.status in ('rejected','deleted') then return a.id; end if;
  update public.media_assets
  set status=p_status,
      deleted_at=case when p_status='deleted' then now() else deleted_at end,
      review_note=coalesce(nullif(trim(p_reason),''),review_note)
  where id=a.id;

  v_day:=a.created_at::date;
  update public.storage_usage
  set images_count=greatest(images_count-case when a.kind='image' then 1 else 0 end,0),
      videos_count=greatest(videos_count-case when a.kind='video' then 1 else 0 end,0),
      bytes_used=greatest(bytes_used-a.bytes,0),
      updated_at=now()
  where shop_id=a.shop_id and media_date=v_day;
  return a.id;
end;
$$;

create or replace function public.storage_shop_usage(p_shop uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  if not (
    public.owns_shop(p_shop)
    or public.is_owner()
    or public.is_moderator()
    or private.influencer_shop_has_permission(p_shop,'media.manage')
  ) then raise exception 'Acces refuse.'; end if;
  return (
    select jsonb_build_object(
      'shop_id',p_shop,
      'bytes_used',coalesce((select sum(bytes_used) from public.storage_usage where shop_id=p_shop),0),
      'images_today',coalesce((select images_count from public.storage_usage
        where shop_id=p_shop and media_date=current_date),0),
      'videos_today',coalesce((select videos_count from public.storage_usage
        where shop_id=p_shop and media_date=current_date),0)
    )
  );
end;
$$;

-- A delegated media manager can read asset metadata, but finance or identity files remain out of scope.
drop policy if exists "stockage: vendeur voit ses medias" on public.media_assets;
drop policy if exists "stockage: staff voit tout" on public.media_assets;
create policy media_assets_owner_or_delegated_read on public.media_assets
for select to authenticated
using (
  public.owns_shop(shop_id)
  or public.is_owner()
  or public.is_moderator()
  or (
    bucket='product-images'
    and private.influencer_shop_has_permission(shop_id,'media.manage')
  )
);

-- The existing insert policy already requires the uploader's own first folder.
-- Owners can later replace/delete assets that belong to their shop; delegates operate under their own folder.
drop policy if exists "fichiers: modif dans son dossier" on storage.objects;
create policy "fichiers: modif dans son dossier"
on storage.objects for update to authenticated
using (
  bucket_id=any(array['shop-logos','product-images','product-videos'])
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or exists (
      select 1 from public.media_assets m
      where m.bucket=bucket_id and m.storage_path=name
        and public.owns_shop(m.shop_id)
    )
    or public.is_admin()
  )
)
with check (
  bucket_id=any(array['shop-logos','product-images','product-videos'])
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or exists (
      select 1 from public.media_assets m
      where m.bucket=bucket_id and m.storage_path=name
        and public.owns_shop(m.shop_id)
    )
    or public.is_admin()
  )
);

drop policy if exists "fichiers: suppression dans son dossier" on storage.objects;
create policy "fichiers: suppression dans son dossier"
on storage.objects for delete to authenticated
using (
  bucket_id=any(array['shop-logos','product-images','product-videos'])
  and (
    (storage.foldername(name))[1]=(select auth.uid())::text
    or exists (
      select 1 from public.media_assets m
      where m.bucket=bucket_id and m.storage_path=name
        and public.owns_shop(m.shop_id)
    )
    or public.is_admin()
  )
);

revoke all on function public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer) from public,anon;
grant execute on function public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer) to authenticated,service_role;
revoke all on function public.storage_release(uuid,text,text) from public,anon;
grant execute on function public.storage_release(uuid,text,text) to authenticated,service_role;
revoke all on function public.storage_shop_usage(uuid) from public,anon;
grant execute on function public.storage_shop_usage(uuid) to authenticated;
