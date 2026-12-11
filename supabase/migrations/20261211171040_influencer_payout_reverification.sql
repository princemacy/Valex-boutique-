
drop function if exists public.influencer_campaign_admin_pay_tier(uuid);
create or replace function public.influencer_campaign_admin_pay_tier(
  p_tier uuid,p_views bigint,p_is_public boolean,p_owner_matches boolean,p_note text default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations;
  v_fee bigint; v_total bigint; v_seller_acct uuid; v_creator_acct uuid; v_revenue uuid;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  if p_views is null or p_views<0 then raise exception 'Nombre de vues invalide.'; end if;
  select * into t from public.influencer_campaign_tiers where id=p_tier for update;
  if not found then raise exception 'Palier introuvable.'; end if;
  if t.status='paid' then return jsonb_build_object('status','already_paid'); end if;
  if t.status<>'won' then raise exception 'Aucun gagnant vérifié pour ce palier.'; end if;
  select * into c from public.influencer_campaigns where id=t.campaign_id for update;
  select * into p from public.influencer_campaign_participations where id=t.winner_participation_id for update;
  update public.influencer_campaign_participations set views_latest=p_views,views_checked_at=now(),
    is_public_latest=p_is_public,owner_matches_latest=p_owner_matches,
    review_note=nullif(trim(p_note),''),status=
      case when p_is_public is distinct from true or p_owner_matches is distinct from true then 'disputed' else 'submitted' end,
    updated_at=now() where id=p.id;
  if p_is_public is distinct from true or p_owner_matches is distinct from true then
    insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
    values(c.id,t.id,p.id,auth.uid(),'tier_payment_held',jsonb_build_object('public',p_is_public,'owner_matches',p_owner_matches,'views',p_views,'note',p_note));
    return jsonb_build_object('status','hold','message','Vidéo privée ou propriété non confirmée. Paiement bloqué.');
  end if;
  if p_views<t.threshold_views then
    insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
    values(c.id,t.id,p.id,auth.uid(),'tier_payment_held',jsonb_build_object('reason','views_below_threshold','views',p_views,'threshold',t.threshold_views));
    return jsonb_build_object('status','below_threshold','message','Le seuil de vues n’est plus atteint.');
  end if;
  if p.video_published_at is null or p.video_published_at + make_interval(days=>c.min_days_public)>now() then
    return jsonb_build_object('status','retention_pending','message','La période de maintien public de '||c.min_days_public||' jours n’est pas terminée.');
  end if;
  v_fee:=ceil(t.reward_cents*c.fee_bps/10000.0)::bigint;
  v_total:=t.reward_cents+v_fee;
  v_seller_acct:=public.wallet_account_for(c.seller_id);
  v_creator_acct:=public.wallet_account_for(p.creator_id);
  v_revenue:=public.platform_account('valex_revenue');
  perform public.ledger_post('influencer-campaign:tier-pay:'||t.id,'reward',v_total,
    jsonb_build_array(
      jsonb_build_object('account_id',v_seller_acct,'bucket','blocked','amount_cents',-v_total),
      jsonb_build_object('account_id',v_creator_acct,'bucket','available','amount_cents',t.reward_cents),
      jsonb_build_object('account_id',v_revenue,'bucket','available','amount_cents',v_fee)
    ),null,null,'Défi influenceur : paiement du palier '||t.threshold_views,auth.uid());
  update public.influencer_campaign_tiers set status='paid',paid_at=now() where id=t.id;
  update public.influencer_campaigns set paid_cents=paid_cents+v_total,updated_at=now() where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
  values(c.id,t.id,p.id,auth.uid(),'tier_paid',jsonb_build_object('reward_cents',t.reward_cents,'fee_cents',v_fee,'views',p_views));
  return jsonb_build_object('status','paid','reward_cents',t.reward_cents,'fee_cents',v_fee);
end $$;
revoke all on function public.influencer_campaign_admin_pay_tier(uuid,bigint,boolean,boolean,text) from public,anon;
grant execute on function public.influencer_campaign_admin_pay_tier(uuid,bigint,boolean,boolean,text) to authenticated;
