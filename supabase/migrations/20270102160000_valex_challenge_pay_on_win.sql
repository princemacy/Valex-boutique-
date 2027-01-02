-- Exception décidée par la propriétaire (2 janvier 2027) : un défi de VAlex peut s'ouvrir
-- sans budget réservé. La récompense est prise sur son solde disponible au paiement.
-- Les autres boutiques réservent toujours leur budget avant l'ouverture.
alter table public.influencer_campaigns add column if not exists pay_on_win boolean not null default false;
comment on column public.influencer_campaigns.pay_on_win is 'Réservé aux défis de VAlex : aucun budget bloqué, paiement depuis le solde disponible.';

create or replace function public.influencer_campaign_admin_pay_tier(p_tier uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations;
  v_fee bigint; v_total bigint; v_available bigint;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  select * into t from public.influencer_campaign_tiers where id=p_tier;
  if not found then raise exception 'Palier introuvable.'; end if;
  select * into c from public.influencer_campaigns where id=t.campaign_id for update;
  select * into t from public.influencer_campaign_tiers where id=p_tier for update;
  if t.status='paid' then return jsonb_build_object('status','already_paid'); end if;
  if t.status<>'won' then raise exception 'Aucun gagnant pour ce palier.'; end if;
  select * into p from public.influencer_campaign_participations where id=t.winner_participation_id for update;
  if p.status='rejected' then raise exception 'Cette participation a été refusée.'; end if;
  if p.video_url is null then raise exception 'Le gagnant n’a pas encore donné le lien de sa publication.'; end if;
  v_fee:=ceil(t.reward_cents*c.fee_bps/10000.0)::bigint;
  v_total:=t.reward_cents+v_fee;
  if c.pay_on_win then
    select coalesce((select w.available_cents from public.wallet_accounts w where w.user_id=c.seller_id),0) into v_available;
    if v_available<v_total then
      raise exception 'Rechargez d’abord le portefeuille de la boutique : il faut % GDS, il manque % GDS.',
        trim(to_char(v_total/100.0,'FM999999990.00')), trim(to_char((v_total-v_available)/100.0,'FM999999990.00'));
    end if;
  elsif c.reserved_cents-c.paid_cents<v_total then raise exception 'Budget réservé insuffisant.';
  end if;
  perform public.ledger_post('influencer-campaign:tier-pay:'||t.id,'reward',v_total,
    jsonb_build_array(
      jsonb_build_object('account_id',public.wallet_account_for(c.seller_id),'bucket',case when c.pay_on_win then 'available' else 'blocked' end,'amount_cents',-v_total),
      jsonb_build_object('account_id',public.wallet_account_for(p.creator_id),'bucket','available','amount_cents',t.reward_cents),
      jsonb_build_object('account_id',public.platform_account('valex_revenue'),'bucket','available','amount_cents',v_fee)
    ),null,null,'Défi : palier de '||t.threshold_clicks||' clics',auth.uid());
  update public.influencer_campaign_tiers set status='paid',paid_at=now() where id=t.id;
  update public.influencer_campaigns set paid_cents=paid_cents+v_total,updated_at=now(),
    status=case when exists(select 1 from public.influencer_campaign_tiers where campaign_id=c.id and status in('open','won')) then status else 'closed' end
    where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
  values(c.id,t.id,p.id,auth.uid(),'tier_paid',jsonb_build_object('reward_cents',t.reward_cents,'fee_cents',v_fee,'clicks',p.clicks,'note',nullif(trim(p_note),'')));
  perform public.notify_user(p.creator_id,'challenge','Récompense payée',
    'Votre récompense de '||(t.reward_cents/100)||' GDS est dans votre portefeuille VAlex.','challenge-paid:'||t.id,
    jsonb_build_object('url','/#/portefeuille'));
  return jsonb_build_object('status','paid','reward_cents',t.reward_cents,'fee_cents',v_fee);
end $function$;
