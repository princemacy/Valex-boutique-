create or replace function public.storage_set_publish_bucket(p_asset uuid,p_bucket text)
returns void
language plpgsql
security definer
set search_path=public,private,pg_temp
as $$
declare a record; v_owner boolean; v_delegate boolean;
begin
  if p_bucket not in ('product-images','shop-logos') then raise exception 'Bucket de publication invalide.'; end if;
  select * into a from public.media_assets where id=p_asset for update;
  if a.id is null then raise exception 'Media introuvable.'; end if;
  v_owner := public.owns_shop(a.shop_id) or public.is_owner() or public.is_moderator();
  v_delegate := a.product_id is not null
    and private.influencer_shop_has_permission(a.shop_id,'media.manage');
  if not v_owner and not v_delegate then raise exception 'Acces refuse.'; end if;
  if v_delegate and not v_owner and p_bucket<>'product-images' then
    raise exception 'Un influenceur ne peut publier que des images produit.';
  end if;
  if a.bucket<>'media-staging' or a.status not in ('pending','quarantined') then
    raise exception 'Media non staged.';
  end if;
  update public.media_assets set publish_bucket=p_bucket where id=p_asset;
end;
$$;
revoke all on function public.storage_set_publish_bucket(uuid,text) from public,anon;
grant execute on function public.storage_set_publish_bucket(uuid,text) to authenticated;
