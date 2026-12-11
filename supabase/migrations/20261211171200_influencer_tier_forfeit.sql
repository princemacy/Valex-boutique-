
create or replace function public.influencer_campaign_admin_forfeit_tier(p_tier uuid,p_reason text)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason))<10 then raise exception 'Un motif détaillé d’au moins 10 caractères est requis.'; end if;
  select * into t from public.influencer_campaign_tiers where id=p_tier for update;
  if not found or t.status<>'won' then raise exception 'Aucun gagnant en attente pour ce palier.'; end if;
  select * into c from public.influencer_campaigns where id=t.campaign_id for update;
  if c.status<>'open' then raise exception 'La campagne n’est plus ouverte.'; end if;
  select * into p from public.influencer_campaign_participations where id=t.winner_participation_id for update;
  update public.influencer_campaign_participations set status='rejected',review_note=trim(p_reason),updated_at=now() where id=p.id;
  update public.influencer_campaign_tiers set status='open',winner_participation_id=null,winner_creator_id=null,claimed_at=null,paid_at=null where id=t.id;
  insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
  values(c.id,t.id,p.id,auth.uid(),'tier_winner_forfeited',jsonb_build_object('reason',trim(p_reason),'reopened',true));
  return 'reopened';
end $$;
revoke all on function public.influencer_campaign_admin_forfeit_tier(uuid,text) from public,anon;
grant execute on function public.influencer_campaign_admin_forfeit_tier(uuid,text) to authenticated;
