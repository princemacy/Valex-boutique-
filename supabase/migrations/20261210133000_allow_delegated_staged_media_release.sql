create or replace function public.storage_release(
  p_asset uuid,
  p_reason text default null,
  p_status text default 'deleted'
)
returns uuid
language plpgsql
security definer
set search_path=public,private,pg_temp
as $$
declare a record; v_day date;
begin
  if p_status not in ('rejected','deleted') then raise exception 'Statut de retrait inconnu.'; end if;
  select * into a from public.media_assets where id=p_asset for update;
  if a.id is null then raise exception 'Media introuvable.'; end if;
  if not (
    public.owns_shop(a.shop_id)
    or public.is_owner()
    or public.is_moderator()
    or (a.bucket in ('product-images','media-staging') and a.product_id is not null
      and private.influencer_shop_has_permission(a.shop_id,'media.manage'))
  ) then raise exception 'Acces refuse.'; end if;
  if a.status in ('rejected','deleted') then return a.id; end if;
  update public.media_assets set status=p_status,
    deleted_at=case when p_status='deleted' then now() else deleted_at end,
    reviewed_by=case when public.is_owner() or public.is_moderator() then auth.uid() else reviewed_by end,
    reviewed_at=case when public.is_owner() or public.is_moderator() then now() else reviewed_at end,
    review_note=coalesce(nullif(trim(p_reason),''),review_note)
  where id=a.id;
  v_day:=a.created_at::date;
  update public.storage_usage
  set images_count=greatest(images_count-case when a.kind='image' then 1 else 0 end,0),
      videos_count=greatest(videos_count-case when a.kind='video' then 1 else 0 end,0),
      bytes_used=greatest(bytes_used-a.bytes,0),updated_at=now()
  where shop_id=a.shop_id and media_date=v_day;
  return a.id;
end
$$;
revoke all on function public.storage_release(uuid,text,text) from public,anon;
grant execute on function public.storage_release(uuid,text,text) to authenticated,service_role;
