-- Phase 1: creators can apply without TikTok OAuth; VAlex staff verify manually.
CREATE OR REPLACE FUNCTION public.challenge_apply(p_challenge uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $function$
declare c public.influencer_challenges; v_n int; v_id uuid; v_per bigint;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into c from public.influencer_challenges where id=p_challenge for update;
  if not found or c.status <> 'open' or c.deadline_at < now() then raise exception 'Ce défi n''est plus ouvert.'; end if;
  if c.seller_id = auth.uid() then raise exception 'Vous ne pouvez pas participer à votre propre défi.'; end if;
  select count(*) into v_n from public.challenge_participations where challenge_id=c.id and status not in ('rejected','expired');
  if v_n >= c.max_creators then raise exception 'Toutes les places sont prises.'; end if;
  if exists(select 1 from public.challenge_participations where challenge_id=c.id and creator_id=auth.uid() and status not in ('rejected','expired')) then
    raise exception 'Vous avez déjà une participation active à ce défi.';
  end if;
  v_per := c.reward_cents + (c.reward_cents*c.fee_bps)/10000;
  insert into public.challenge_participations(challenge_id,creator_id,reserved_cents) values(c.id,auth.uid(),v_per) returning id into v_id;
  insert into public.challenge_audit(challenge_id,participation_id,actor,action,detail)
  values(c.id,v_id,auth.uid(),'applied',jsonb_build_object('review_mode','manual_admin'));
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.challenge_record_views(
  p_participation uuid,p_views bigint,p_is_public boolean,p_published_at timestamptz,p_owner_matches boolean
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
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
  insert into public.challenge_view_snapshots(participation_id,views,is_public) values(p.id,p_views,p_is_public);
  update public.challenge_participations set views_latest=p_views,views_checked_at=now(),
    video_published_at=coalesce(p_published_at,video_published_at) where id=p.id;
  if p.status='paid' then return 'already_paid'; end if;
  if p.status not in ('submitted','verified') then return 'ignored'; end if;
  if not p_owner_matches then
    update public.challenge_participations set status='disputed',review_note='La propriété du compte ou de la vidéo n’a pas été confirmée par l’administration.' where id=p.id;
    return 'disputed';
  end if;
  if not p_is_public or p_views<c.target_views or (p_published_at is not null and p_published_at>c.deadline_at) then return 'waiting'; end if;
  if not exists(select 1 from public.challenge_view_snapshots s where s.participation_id=p.id and s.is_public and s.observed_at<=now()-make_interval(days=>c.min_days_public)) then
    update public.challenge_participations set status='verified' where id=p.id;
    return 'verified_waiting_period';
  end if;
  v_reward:=c.reward_cents; v_fee:=(c.reward_cents*c.fee_bps)/10000;
  v_seller_acct:=public.wallet_account_for(c.seller_id);
  v_creator_acct:=public.wallet_account_for(p.creator_id);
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

CREATE OR REPLACE FUNCTION public.admin_challenge_queue()
RETURNS TABLE(
 participation_id uuid,challenge_id uuid,creator_id uuid,creator_name text,creator_username text,
 challenge_title text,video_url text,status text,views_latest bigint,views_checked_at timestamptz,
 video_published_at timestamptz,target_views integer,min_days_public integer,deadline_at timestamptz,
 created_at timestamptz,review_note text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
begin
 if not public.is_admin() then raise exception 'Accès réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
 return query
 select p.id,p.challenge_id,p.creator_id,trim(coalesce(pr.first_name,'')||' '||coalesce(pr.last_name,'')),
 pr.username,c.title,p.video_url,p.status,p.views_latest,p.views_checked_at,p.video_published_at,
 c.target_views,c.min_days_public,c.deadline_at,p.created_at,p.review_note
 from public.challenge_participations p join public.influencer_challenges c on c.id=p.challenge_id
 left join public.profiles pr on pr.id=p.creator_id
 where p.status in ('submitted','verified','disputed')
 order by case p.status when 'submitted' then 0 when 'verified' then 1 else 2 end,p.created_at asc limit 300;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_challenge_review(
 p_participation uuid,p_views bigint,p_is_public boolean,p_published_at timestamptz,
 p_owner_matches boolean,p_note text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
declare v_actor uuid:=auth.uid(); v_status text;
begin
 if not public.is_admin() then raise exception 'Accès réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
 if p_views is null or p_views<0 or p_views>10000000000 then raise exception 'Nombre de vues invalide.'; end if;
 if length(coalesce(p_note,''))>500 then raise exception 'La note ne peut dépasser 500 caractères.'; end if;
 v_status:=public.challenge_record_views(p_participation,p_views,p_is_public,p_published_at,p_owner_matches);
 update public.challenge_participations set review_note=nullif(trim(coalesce(p_note,'')),'')
 where id=p_participation and status<>'paid' and coalesce(trim(p_note),'')<>'';
 insert into public.challenge_audit(challenge_id,participation_id,actor,action,detail)
 select challenge_id,id,v_actor,'manual_review',jsonb_build_object('views',p_views,'is_public',p_is_public,
 'published_at',p_published_at,'owner_matches',p_owner_matches,'result',v_status,'note',nullif(trim(coalesce(p_note,'')),''))
 from public.challenge_participations where id=p_participation;
 return jsonb_build_object('status',v_status,'manual_review',true);
end $function$;

REVOKE ALL ON FUNCTION public.admin_challenge_queue() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_challenge_queue() TO authenticated;
REVOKE ALL ON FUNCTION public.admin_challenge_review(uuid,bigint,boolean,timestamptz,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_challenge_review(uuid,bigint,boolean,timestamptz,boolean,text) TO authenticated;
