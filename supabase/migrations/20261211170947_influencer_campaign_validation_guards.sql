
create or replace function public.influencer_campaign_submit(
  p_participation uuid,p_video_url text,p_video_published_at timestamptz,p_paid_partnership boolean,p_evidence_media_key text default null
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.influencer_campaign_participations; c public.influencer_campaigns;
begin
  select * into p from public.influencer_campaign_participations where id=p_participation for update;
  if not found or p.creator_id is distinct from auth.uid() then raise exception 'Participation introuvable.'; end if;
  select * into c from public.influencer_campaigns where id=p.campaign_id;
  if p.status not in ('accepted','submitted') then raise exception 'Cette participation ne peut plus être modifiée.'; end if;
  if p_paid_partnership is distinct from true then raise exception 'Activez la déclaration de partenariat rémunéré sur TikTok.'; end if;
  if p_video_url is null or p_video_url !~* '^https://([a-z0-9-]+\.)?tiktok\.com/' then raise exception 'Lien TikTok invalide.'; end if;
  if p_video_published_at is null or p_video_published_at>now() or p_video_published_at>c.deadline_at then raise exception 'Date de publication invalide ou après la date limite.'; end if;
  if p_evidence_media_key is not null and p_evidence_media_key !~ ('^'||auth.uid()::text||'/challenges/[A-Za-z0-9._-]+$') then raise exception 'Fichier de preuve non autorisé.'; end if;
  update public.influencer_campaign_participations set video_url=trim(p_video_url),video_published_at=p_video_published_at,
    evidence_media_key=p_evidence_media_key,status='submitted',updated_at=now() where id=p.id;
  insert into public.influencer_campaign_audit(campaign_id,participation_id,actor,action,detail)
  values(c.id,p.id,auth.uid(),'video_submitted',jsonb_build_object('video_url',p_video_url,'published_at',p_video_published_at));
end $$;

create or replace function public.influencer_campaign_admin_record_views(
  p_participation uuid,p_threshold_views bigint,p_views bigint,p_is_public boolean,p_owner_matches boolean,p_note text default null
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.influencer_campaign_participations; c public.influencer_campaigns; t public.influencer_campaign_tiers;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  if p_views is null or p_views<0 then raise exception 'Nombre de vues invalide.'; end if;
  select * into p from public.influencer_campaign_participations where id=p_participation for update;
  if not found or p.status not in ('submitted','disputed') then raise exception 'Soumission introuvable ou non vérifiable.'; end if;
  select * into c from public.influencer_campaigns where id=p.campaign_id for update;
  select * into t from public.influencer_campaign_tiers where campaign_id=c.id and threshold_views=p_threshold_views for update;
  if not found then raise exception 'Palier introuvable.'; end if;
  update public.influencer_campaign_participations set views_latest=p_views,views_checked_at=now(),
    is_public_latest=p_is_public,owner_matches_latest=p_owner_matches,review_note=nullif(trim(p_note),''),status=
      case when p_is_public is distinct from true or p_owner_matches is distinct from true then 'disputed' else 'submitted' end,updated_at=now()
  where id=p.id;
  if p_is_public is distinct from true or p_owner_matches is distinct from true then
    insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
    values(c.id,t.id,p.id,auth.uid(),'tier_check_rejected',jsonb_build_object('public',p_is_public,'owner_matches',p_owner_matches,'note',p_note));
    return 'disputed';
  end if;
  if p_views<t.threshold_views then return 'below_threshold'; end if;
  if t.status<>'open' then return case when t.status='paid' then 'already_paid' else 'already_claimed' end; end if;
  if p.video_published_at is null or p.video_published_at>c.deadline_at then raise exception 'La vidéo a été publiée après la date limite.'; end if;
  update public.influencer_campaign_tiers set status='won',winner_participation_id=p.id,winner_creator_id=p.creator_id,claimed_at=now()
  where id=t.id and status='open';
  if not found then return 'already_claimed'; end if;
  insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
  values(c.id,t.id,p.id,auth.uid(),'tier_won_pending_retention',jsonb_build_object('views',p_views,'threshold',t.threshold_views,'note',p_note));
  return 'won_pending_retention';
end $$;
revoke all on function public.influencer_campaign_submit(uuid,text,timestamptz,boolean,text) from public,anon;
revoke all on function public.influencer_campaign_admin_record_views(uuid,bigint,bigint,boolean,boolean,text) from public,anon;
grant execute on function public.influencer_campaign_submit(uuid,text,timestamptz,boolean,text) to authenticated;
grant execute on function public.influencer_campaign_admin_record_views(uuid,bigint,bigint,boolean,boolean,text) to authenticated;
