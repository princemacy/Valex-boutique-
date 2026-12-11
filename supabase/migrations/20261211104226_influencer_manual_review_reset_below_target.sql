-- Reset the retention period when identity, visibility, view threshold, or deadline checks fail.
CREATE OR REPLACE FUNCTION public.challenge_record_views(
 p_participation uuid,p_views bigint,p_is_public boolean,p_published_at timestamptz,p_owner_matches boolean
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
declare p public.challenge_participations; c public.influencer_challenges;
 v_reward bigint; v_fee bigint; v_creator_acct uuid; v_seller_acct uuid; v_rev uuid;
begin
 if coalesce(auth.role(),'') <> 'service_role' and not public.is_admin() then
  raise exception 'Réservé au serveur ou à l’administration VAlex avec MFA.' using errcode='42501';
 end if;
 select * into p from public.challenge_participations where id=p_participation for update;
 if not found then raise exception 'Participation introuvable.'; end if;
 select * into c from public.influencer_challenges where id=p.challenge_id for update;
 if p.status='paid' then return 'already_paid'; end if;
 if p.status not in ('submitted','verified','disputed') then return 'ignored'; end if;
 if not p_owner_matches or not p_is_public or p_views<c.target_views
    or (p_published_at is not null and p_published_at>c.deadline_at) then
  delete from public.challenge_view_snapshots where participation_id=p.id;
 end if;
 insert into public.challenge_view_snapshots(participation_id,views,is_public) values(p.id,p_views,p_is_public);
 update public.challenge_participations set views_latest=p_views,views_checked_at=now(),
  video_published_at=coalesce(p_published_at,video_published_at) where id=p.id;
 if not p_owner_matches then
  update public.challenge_participations set status='disputed',
   review_note='La propriété du compte ou de la vidéo n’a pas été confirmée par l’administration.' where id=p.id;
  return 'disputed';
 end if;
 if not p_is_public or p_views<c.target_views or (p_published_at is not null and p_published_at>c.deadline_at) then
  update public.challenge_participations set status='submitted' where id=p.id and status in ('verified','disputed');
  return 'waiting';
 end if;
 if not exists(select 1 from public.challenge_view_snapshots s where s.participation_id=p.id and s.is_public
  and s.views>=c.target_views and s.observed_at<=now()-make_interval(days=>c.min_days_public)) then
  update public.challenge_participations set status='verified' where id=p.id;
  return 'verified_waiting_period';
 end if;
 v_reward:=c.reward_cents; v_fee:=(c.reward_cents*c.fee_bps)/10000;
 v_seller_acct:=public.wallet_account_for(c.seller_id); v_creator_acct:=public.wallet_account_for(p.creator_id);
 v_rev:=public.platform_account('valex_revenue');
 perform public.ledger_post('challenge:pay:'||p.id,'reward',v_reward+v_fee,jsonb_build_array(
  jsonb_build_object('account_id',v_seller_acct,'bucket','blocked','amount_cents',-(v_reward+v_fee)),
  jsonb_build_object('account_id',v_creator_acct,'bucket','available','amount_cents',v_reward),
  jsonb_build_object('account_id',v_rev,'bucket','available','amount_cents',v_fee)
 ),null,null,'Défi influenceur : récompense créateur',null);
 update public.challenge_participations set status='paid',paid_at=now() where id=p.id;
 update public.influencer_challenges set paid_cents=paid_cents+v_reward+v_fee where id=c.id;
 insert into public.challenge_audit(challenge_id,participation_id,action,detail)
 values(c.id,p.id,'paid',jsonb_build_object('reward_cents',v_reward,'fee_cents',v_fee,'views',p_views,'review_mode','manual_admin'));
 return 'paid';
end $function$;
