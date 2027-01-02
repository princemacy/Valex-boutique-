-- Défis influenceurs : règles de la propriétaire (31 décembre 2026) et annonce publique.
--  * commission VAlex 5 % au lieu de 10 %, publication gratuite au lieu de 250 GDS ;
--  * paiement dès la validation, sans attente de 30 jours ;
--  * vidéo TikTok, Facebook, Instagram ou YouTube ;
--  * dès qu'une personne participe, le budget reste réservé jusqu'à la date limite.
-- Bandeau de l'accueil : `ad_home` lit sans écrire.

-- 1. ad_home ne fait que lire. Déclarée STABLE, PostgREST l'exécute en lecture seule :
--    `private.take_limit` n'ajoute plus une demande par produit lu. Avant, deux affichages
--    de l'accueil dépassaient les 120 demandes par minute d'un compte connecté (erreur 429).
alter function public.ad_home() stable;

-- 2. Frais et délai.
alter table public.influencer_campaigns drop constraint if exists influencer_campaigns_fee_bps_check;
alter table public.influencer_campaigns add constraint influencer_campaigns_fee_bps_check check (fee_bps in (500, 1000));
alter table public.influencer_campaigns alter column fee_bps set default 500;
alter table public.influencer_campaigns drop constraint if exists influencer_campaigns_publish_fee_cents_check;
alter table public.influencer_campaigns add constraint influencer_campaigns_publish_fee_cents_check check (publish_fee_cents in (0, 25000));
alter table public.influencer_campaigns alter column publish_fee_cents set default 0;
alter table public.influencer_campaigns drop constraint if exists influencer_campaigns_min_days_public_check;
alter table public.influencer_campaigns add constraint influencer_campaigns_min_days_public_check check (min_days_public between 0 and 60);
alter table public.influencer_campaigns alter column min_days_public set default 0;
alter table public.influencer_campaigns add column if not exists announced_at timestamptz;
comment on column public.influencer_campaigns.announced_at is
  'Brouillon annoncé au public sous « Ouvre bientôt ». Posé seulement par VAlex.';

CREATE OR REPLACE FUNCTION public.influencer_campaign_publish(p_campaign uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c public.influencer_campaigns; v_reward bigint; v_fee bigint; v_total bigint;
  v_seller_acct uuid; v_revenue uuid; v_available bigint;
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
  select coalesce(sum(ceil(reward_cents*c.fee_bps/10000.0)),0) into v_fee
    from public.influencer_campaign_tiers where campaign_id=c.id;
  v_total:=v_reward+v_fee+c.publish_fee_cents;
  select coalesce((select w.available_cents from public.wallet_accounts w where w.user_id=c.seller_id),0) into v_available;
  if v_available<v_total then
    raise exception 'Solde insuffisant : il faut % GDS dans votre portefeuille VAlex, il manque % GDS.',
      trim(to_char(v_total/100.0,'FM999999990.00')), trim(to_char((v_total-v_available)/100.0,'FM999999990.00'));
  end if;
  perform public.wallet_move(c.seller_id,v_total,'available','blocked','influencer-campaign:reserve:'||c.id,null,'Défi influenceur : budget et frais réservés');
  v_seller_acct:=public.wallet_account_for(c.seller_id);
  v_revenue:=public.platform_account('valex_revenue');
  if c.publish_fee_cents>0 then
  perform public.ledger_post('influencer-campaign:publish-fee:'||c.id,'fee',c.publish_fee_cents,
    jsonb_build_array(
      jsonb_build_object('account_id',v_seller_acct,'bucket','blocked','amount_cents',-c.publish_fee_cents),
      jsonb_build_object('account_id',v_revenue,'bucket','available','amount_cents',c.publish_fee_cents)
    ),null,null,'Frais fixes de publication du défi influenceur',auth.uid());
  end if;
  update public.influencer_campaigns set status='open',reserved_cents=v_total,paid_cents=c.publish_fee_cents,published_at=now(),updated_at=now()
  where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_published',jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total));
  return jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total);
end $function$;

CREATE OR REPLACE FUNCTION public.influencer_campaign_close(p_campaign uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c public.influencer_campaigns; v_pending int; v_release bigint;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or (c.seller_id<>auth.uid() and not public.is_admin()) then raise exception 'Campagne introuvable.'; end if;
  if c.status<>'open' then raise exception 'Cette campagne n’est pas ouverte.'; end if;
  select count(*) into v_pending from public.influencer_campaign_tiers where campaign_id=c.id and status='won';
  if v_pending>0 then raise exception 'Des paliers ont un gagnant en attente de paiement.'; end if;
  if c.deadline_at>now()
     and exists(select 1 from public.influencer_campaign_participations where campaign_id=c.id)
     and exists(select 1 from public.influencer_campaign_tiers where campaign_id=c.id and status='open') then
    raise exception 'Des créateurs participent déjà : le budget reste réservé jusqu’à la date limite.';
  end if;
  v_release:=greatest(c.reserved_cents-c.paid_cents,0);
  if v_release>0 then
    perform public.wallet_move(c.seller_id,v_release,'blocked','available','influencer-campaign:release:'||c.id,null,'Défi influenceur : budget non utilisé libéré');
  end if;
  update public.influencer_campaign_tiers set status='cancelled' where campaign_id=c.id and status='open';
  update public.influencer_campaigns set status='closed',updated_at=now() where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_closed',jsonb_build_object('released_cents',v_release));
  return v_release;
end $function$;

CREATE OR REPLACE FUNCTION public.influencer_campaign_submit(p_participation uuid, p_video_url text, p_video_published_at timestamp with time zone, p_paid_partnership boolean, p_evidence_media_key text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p public.influencer_campaign_participations; c public.influencer_campaigns;
begin
  select * into p from public.influencer_campaign_participations where id=p_participation for update;
  if not found or p.creator_id is distinct from auth.uid() then raise exception 'Participation introuvable.'; end if;
  select * into c from public.influencer_campaigns where id=p.campaign_id;
  if p.status not in ('accepted','submitted') then raise exception 'Cette participation ne peut plus être modifiée.'; end if;
  if p_paid_partnership is distinct from true then raise exception 'Activez la mention « partenariat rémunéré » sur votre vidéo.'; end if;
  if p_video_url is null or p_video_url !~* '^https://(([a-z0-9-]+\.)?(tiktok|facebook|instagram|youtube)\.com|youtu\.be|fb\.watch)/[^[:space:]]+$' then raise exception 'Lien invalide : utilisez une vidéo TikTok, Facebook, Instagram ou YouTube.'; end if;
  if p_video_published_at is null or p_video_published_at>now() or p_video_published_at>c.deadline_at then raise exception 'Date de publication invalide ou après la date limite.'; end if;
  if p_evidence_media_key is not null and p_evidence_media_key !~ ('^'||auth.uid()::text||'/challenges/[A-Za-z0-9._-]+$') then raise exception 'Fichier de preuve non autorisé.'; end if;
  update public.influencer_campaign_participations set video_url=trim(p_video_url),video_published_at=p_video_published_at,
    evidence_media_key=p_evidence_media_key,status='submitted',updated_at=now() where id=p.id;
  insert into public.influencer_campaign_audit(campaign_id,participation_id,actor,action,detail)
  values(c.id,p.id,auth.uid(),'video_submitted',jsonb_build_object('video_url',p_video_url,'published_at',p_video_published_at));
end $function$;

-- 3. Lecture publique : défis ouverts, et brouillons annoncés par VAlex.
create or replace function public.influencer_challenges_public()
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce(jsonb_agg(x.defi order by x.rang, x.deadline_at), '[]'::jsonb)
  from (
    select case when c.status='open' then 0 else 1 end as rang, c.deadline_at,
      jsonb_build_object(
        'id', c.id, 'title', c.title, 'brief', c.brief, 'shop', s.name, 'shop_slug', s.slug,
        'state', case when c.status='open' then 'open' else 'soon' end,
        'deadline_at', c.deadline_at,
        'tiers', (select coalesce(jsonb_agg(jsonb_build_object(
            'views', t.threshold_views, 'reward_cents', t.reward_cents, 'status', t.status) order by t.threshold_views), '[]'::jsonb)
          from public.influencer_campaign_tiers t where t.campaign_id=c.id)
      ) as defi
    from public.influencer_campaigns c
    join public.shops s on s.id=c.shop_id
    where s.is_active and s.status='approved' and not s.is_demo
      and c.deadline_at>now()
      and (c.status='open' or (c.status='draft' and c.announced_at is not null))
    order by 1, c.deadline_at
    limit 50
  ) x;
$function$;
revoke all on function public.influencer_challenges_public() from public;
grant execute on function public.influencer_challenges_public() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
