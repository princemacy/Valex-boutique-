create or replace function public.influencer_campaign_publish(p_campaign uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.influencer_campaigns; v_reward bigint; v_fee bigint; v_total bigint;
  v_seller_acct uuid; v_revenue uuid;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or c.seller_id<>auth.uid() then raise exception 'Campagne introuvable.'; end if;
  if c.status<>'draft' then raise exception 'Cette campagne n’est plus un brouillon.'; end if;
  if c.deadline_at<now()+interval '1 day' then raise exception 'La date limite est trop proche.'; end if;
  if not exists(select 1 from public.shops s where s.id=c.shop_id and s.owner_id=auth.uid()
    and s.status='approved' and s.is_active and not s.is_demo) then raise exception 'Boutique non éligible.'; end if;
  if c.product_id is not null and not exists(select 1 from public.products p
    where p.id=c.product_id and p.shop_id=c.shop_id and p.status='published' and not p.is_demo) then
    raise exception 'Le produit lié n’est plus publié ou disponible.';
  end if;
  select coalesce(sum(reward_cents),0) into v_reward from public.influencer_campaign_tiers where campaign_id=c.id;
  if v_reward<=0 then raise exception 'Aucun palier rémunéré.'; end if;
  select coalesce(sum(ceil(reward_cents*1000/10000.0)),0) into v_fee
    from public.influencer_campaign_tiers where campaign_id=c.id;
  v_total:=v_reward+v_fee+c.publish_fee_cents;
  perform public.wallet_move(c.seller_id,v_total,'available','blocked','influencer-campaign:reserve:'||c.id,null,'Défi influenceur : budget et frais réservés');
  v_seller_acct:=public.wallet_account_for(c.seller_id);
  v_revenue:=public.platform_account('valex_revenue');
  perform public.ledger_post('influencer-campaign:publish-fee:'||c.id,'fee',c.publish_fee_cents,
    jsonb_build_array(
      jsonb_build_object('account_id',v_seller_acct,'bucket','blocked','amount_cents',-c.publish_fee_cents),
      jsonb_build_object('account_id',v_revenue,'bucket','available','amount_cents',c.publish_fee_cents)
    ),null,null,'Frais fixes de publication du défi influenceur',auth.uid());
  update public.influencer_campaigns set status='open',reserved_cents=v_total,paid_cents=c.publish_fee_cents,published_at=now(),updated_at=now()
  where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_published',jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total));
  return jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total);
end $$;
revoke all on function public.influencer_campaign_publish(uuid) from public,anon;
grant execute on function public.influencer_campaign_publish(uuid) to authenticated;
