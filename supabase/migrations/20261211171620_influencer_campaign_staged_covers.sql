
alter table public.influencer_campaigns
  add column if not exists cover_media_asset_id uuid references public.media_assets(id) on delete set null,
  add column if not exists cover_media_path text,
  add column if not exists cover_media_status text not null default 'none'
    check (cover_media_status in ('none','pending','approved','rejected','deleted'));

create or replace function public.influencer_sync_campaign_cover()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.influencer_campaigns
     set cover_media_path = case
           when new.bucket='product-images' and new.status='approved' and new.deleted_at is null
           then new.storage_path else null end,
         cover_media_status = case
           when new.deleted_at is not null or new.status='deleted' then 'deleted'
           when new.status='rejected' then 'rejected'
           when new.bucket='product-images' and new.status='approved' then 'approved'
           else 'pending' end,
         updated_at=now()
   where cover_media_asset_id=new.id;
  return new;
end $$;

drop trigger if exists influencer_campaign_cover_sync on public.media_assets;
create trigger influencer_campaign_cover_sync
after update of bucket,storage_path,status,deleted_at on public.media_assets
for each row execute function public.influencer_sync_campaign_cover();

drop function if exists public.influencer_campaign_create(uuid,text,text,timestamptz,uuid,text,jsonb);
create or replace function public.influencer_campaign_create(
  p_shop uuid,p_title text,p_brief text,p_deadline timestamptz,p_product uuid,
  p_cover_media_asset uuid,p_tiers jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_count int; t jsonb; v_threshold bigint; v_reward bigint;
  v_asset public.media_assets; v_cover_path text; v_cover_status text := 'none';
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if not exists(select 1 from public.shops s where s.id=p_shop and s.owner_id=auth.uid()
    and s.status='approved' and s.is_active and not s.is_demo) then
    raise exception 'La boutique doit vous appartenir et être approuvée, active et non démo.';
  end if;
  if p_product is not null and not exists(select 1 from public.products p
    where p.id=p_product and p.shop_id=p_shop and p.status='published' and not p.is_demo) then
    raise exception 'Le produit sélectionné doit être publié dans votre boutique.';
  end if;
  if p_deadline < now()+interval '2 days' then raise exception 'La date limite doit être dans au moins 2 jours.'; end if;
  if p_tiers is null or jsonb_typeof(p_tiers)<>'array' then raise exception 'Sélectionnez au moins un palier.'; end if;
  v_count:=jsonb_array_length(p_tiers);
  if v_count<1 or v_count>5 then raise exception 'Le nombre de paliers est invalide.'; end if;
  if p_cover_media_asset is not null then
    select * into v_asset from public.media_assets where id=p_cover_media_asset for update;
    if not found or v_asset.shop_id<>p_shop or v_asset.uploaded_by<>auth.uid()
       or v_asset.kind<>'image' or v_asset.deleted_at is not null then
      raise exception 'Image de couverture non autorisée.';
    end if;
    if v_asset.bucket='media-staging' and v_asset.status in ('pending','quarantined') then
      perform public.storage_set_publish_bucket(v_asset.id,'product-images');
      v_cover_status:='pending';
    elsif v_asset.bucket='product-images' and v_asset.status='approved' then
      v_cover_path:=v_asset.storage_path;
      v_cover_status:='approved';
    else
      raise exception 'L’image de couverture doit être en attente de modération ou déjà approuvée.';
    end if;
  end if;
  insert into public.influencer_campaigns(
    shop_id,seller_id,product_id,title,brief,cover_media_asset_id,cover_media_path,cover_media_status,deadline_at
  ) values (
    p_shop,auth.uid(),p_product,trim(p_title),trim(p_brief),p_cover_media_asset,v_cover_path,v_cover_status,p_deadline
  ) returning id into v_id;
  for t in select value from jsonb_array_elements(p_tiers) loop
    v_threshold:=(t->>'threshold_views')::bigint;
    v_reward:=round((t->>'reward_gourdes')::numeric*100)::bigint;
    if v_threshold not in (1,1000,10000,100000,1000000) or v_reward<=0 then raise exception 'Palier ou récompense invalide.'; end if;
    insert into public.influencer_campaign_tiers(campaign_id,threshold_views,reward_cents)
    values(v_id,v_threshold,v_reward);
  end loop;
  if (select count(*) from public.influencer_campaign_tiers where campaign_id=v_id)<>v_count then
    raise exception 'Paliers en double.';
  end if;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(v_id,auth.uid(),'campaign_created',jsonb_build_object('tiers',p_tiers,'cover_media_asset_id',p_cover_media_asset));
  return v_id;
end $$;
revoke all on function public.influencer_campaign_create(uuid,text,text,timestamptz,uuid,uuid,jsonb) from public,anon;
grant execute on function public.influencer_campaign_create(uuid,text,text,timestamptz,uuid,uuid,jsonb) to authenticated;
