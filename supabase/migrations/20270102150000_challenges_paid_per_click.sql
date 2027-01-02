-- Défis payés au clic, pour toutes les boutiques (décision de la propriétaire, 2 janvier 2027).
--  * chaque participant reçoit un lien unique ; VAlex compte les clics lui-même ;
--  * trois paliers choisis par la boutique (nombre de clics et récompense) ;
--  * participation illimitée, sans candidature ; le premier arrivé gagne chaque palier ;
--  * 5 % pour VAlex, publication gratuite, budget réservé d'avance ;
--  * l'administration vérifie le gagnant avant le paiement.
-- Aucun défi n'existait : aucune donnée n'est convertie ni supprimée.

-- 1. Bandeau de l'accueil : `ad_home` ne fait que lire. En lecture seule, `private.take_limit`
--    n'ajoute plus une demande par produit lu (erreur 429 des comptes connectés).
alter function public.ad_home() stable;

-- 2. Tables.
alter table public.influencer_campaigns drop constraint if exists influencer_campaigns_fee_bps_check;
alter table public.influencer_campaigns add constraint influencer_campaigns_fee_bps_check check (fee_bps in (500, 1000));
alter table public.influencer_campaigns alter column fee_bps set default 500;
alter table public.influencer_campaigns drop constraint if exists influencer_campaigns_publish_fee_cents_check;
alter table public.influencer_campaigns add constraint influencer_campaigns_publish_fee_cents_check check (publish_fee_cents in (0, 25000));
alter table public.influencer_campaigns alter column publish_fee_cents set default 0;
alter table public.influencer_campaigns add column if not exists announced_at timestamptz;
alter table public.influencer_campaigns add column if not exists target_path text
  check (target_path is null or target_path ~ '^/[A-Za-z0-9/_-]{0,120}$');
comment on column public.influencer_campaigns.announced_at is 'Brouillon annoncé sous « Ouvre bientôt ». Posé seulement par VAlex.';
comment on column public.influencer_campaigns.target_path is 'Page ouverte par les liens. Vide : le produit choisi, sinon la boutique.';

alter table public.influencer_campaign_tiers drop constraint if exists influencer_campaign_tiers_threshold_views_check;
alter table public.influencer_campaign_tiers rename column threshold_views to threshold_clicks;
alter table public.influencer_campaign_tiers add constraint influencer_campaign_tiers_threshold_clicks_check
  check (threshold_clicks between 10 and 1000000);

alter table public.influencer_campaign_participations alter column tiktok_handle drop not null;
alter table public.influencer_campaign_participations add column if not exists display_name text;
alter table public.influencer_campaign_participations add column if not exists link_code text;
alter table public.influencer_campaign_participations add column if not exists clicks bigint not null default 0 check (clicks >= 0);
alter table public.influencer_campaign_participations add column if not exists clicks_refused bigint not null default 0 check (clicks_refused >= 0);
create unique index if not exists influencer_campaign_participations_link_code_key
  on public.influencer_campaign_participations(link_code);

-- Un clic compté par téléphone et par adresse IP, pour chaque lien.
create table if not exists private.challenge_clicks (
  id bigint generated always as identity primary key,
  participation_id uuid not null references public.influencer_campaign_participations(id) on delete cascade,
  device text not null,
  ip_hash text not null,
  country text,
  agent text,
  clicked_at timestamptz not null default now(),
  constraint challenge_clicks_device_key unique (participation_id, device),
  constraint challenge_clicks_ip_key unique (participation_id, ip_hash)
);
create index if not exists challenge_clicks_order_idx on private.challenge_clicks(participation_id, id);
alter table private.challenge_clicks enable row level security;
revoke all on private.challenge_clicks from public, anon, authenticated;

-- 3. Attribution des paliers : le premier qui a atteint le nombre de clics gagne.
create or replace function private.challenge_award(p_campaign uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare c public.influencer_campaigns; t record; w record; n integer := 0;
begin
  select * into c from public.influencer_campaigns where id = p_campaign for update;
  if not found or c.status <> 'open' then return 0; end if;
  for t in select * from public.influencer_campaign_tiers
           where campaign_id = c.id and status = 'open' order by threshold_clicks loop
    select p.id, p.creator_id, p.display_name, k.id as click_id, k.clicked_at into w
      from public.influencer_campaign_participations p
      cross join lateral (
        select q.id, q.clicked_at from private.challenge_clicks q
        where q.participation_id = p.id order by q.id offset t.threshold_clicks - 1 limit 1
      ) k
      where p.campaign_id = c.id and p.status <> 'rejected' and p.clicks >= t.threshold_clicks
      order by k.id limit 1;
    exit when not found;
    update public.influencer_campaign_tiers
      set status = 'won', winner_participation_id = w.id, winner_creator_id = w.creator_id, claimed_at = w.clicked_at
      where id = t.id;
    insert into public.influencer_campaign_audit(campaign_id, tier_id, participation_id, actor, action, detail)
      values (c.id, t.id, w.id, null, 'tier_won', jsonb_build_object('clicks', t.threshold_clicks, 'reached_at', w.clicked_at));
    perform public.notify_user(w.creator_id, 'challenge', 'Vous avez gagné un palier !',
      'Vous êtes le premier à atteindre ' || t.threshold_clicks || ' clics. VAlex vérifie, puis vous paie dans votre portefeuille.',
      'challenge-won:' || t.id || ':' || w.id, jsonb_build_object('url', '/#/defis-influenceur'));
    perform public.notify_user(c.seller_id, 'challenge', 'Un palier de votre défi est gagné',
      c.title || ' : ' || t.threshold_clicks || ' clics atteints par ' || coalesce(w.display_name, 'un participant') || '.',
      'challenge-seller:' || t.id || ':' || w.id, jsonb_build_object('url', '/#/defis-influenceur'));
    perform private.notify_telegram('Défi « ' || c.title || ' » : palier de ' || t.threshold_clicks
      || ' clics gagné. Vérifiez le gagnant avant de payer : https://valexboutique.store/#/defis-influenceur');
    n := n + 1;
  end loop;
  return n;
end $function$;
revoke all on function private.challenge_award(uuid) from public, anon, authenticated;

create or replace function private.challenge_target(c public.influencer_campaigns)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(c.target_path,
    case when c.product_id is not null then '/p/' || c.product_id::text end,
    (select '/b/' || s.slug from public.shops s where s.id = c.shop_id), '/');
$function$;
revoke all on function private.challenge_target(public.influencer_campaigns) from public, anon, authenticated;

-- 4. Ouverture d'un lien : lecture simple, sans compter (aperçu WhatsApp, Facebook…).
create or replace function public.challenge_link(p_code text)
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object('target', private.challenge_target(c), 'shop', s.name)
  from public.influencer_campaign_participations p
  join public.influencer_campaigns c on c.id = p.campaign_id
  join public.shops s on s.id = c.shop_id
  where p.link_code = lower(p_code) and p_code ~ '^[A-Za-z0-9]{8}$';
$function$;

-- 5. Un clic. Appelé par la page du lien, une fois affichée sur un vrai téléphone.
create or replace function public.challenge_click(p_code text, p_device text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare p public.influencer_campaign_participations; c public.influencer_campaigns;
  hdr json := '{}'::json; v_ip text; v_agent text; v_clicks bigint; v_target text; v_id bigint;
begin
  perform private.take_limit('challenge_click', 60, interval '10 minutes');
  if p_code is null or p_code !~ '^[A-Za-z0-9]{8}$' then return jsonb_build_object('target', '/', 'counted', false); end if;
  select * into p from public.influencer_campaign_participations where link_code = lower(p_code);
  if not found then return jsonb_build_object('target', '/', 'counted', false); end if;
  select * into c from public.influencer_campaigns where id = p.campaign_id;
  v_target := private.challenge_target(c);
  if c.status <> 'open' or c.deadline_at <= now() or p.status = 'rejected'
     or p.creator_id is not distinct from auth.uid()
     or not exists (select 1 from public.influencer_campaign_tiers where campaign_id = c.id and status = 'open') then
    return jsonb_build_object('target', v_target, 'counted', false);
  end if;
  begin
    hdr := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
    v_ip := host(network(case when family((hdr->>'cf-connecting-ip')::inet) = 6
      then set_masklen((hdr->>'cf-connecting-ip')::inet, 64) else (hdr->>'cf-connecting-ip')::inet end));
  exception when others then v_ip := null;
  end;
  v_agent := left(coalesce(hdr->>'user-agent', ''), 300);
  if v_ip is null or p_device is null or p_device !~ '^[0-9a-f-]{36}$' or length(v_agent) < 20
     or v_agent ~* '(bot|crawl|spider|preview|facebookexternalhit|headless|python|curl|wget|okhttp|node|axios)' then
    update public.influencer_campaign_participations set clicks_refused = clicks_refused + 1 where id = p.id;
    return jsonb_build_object('target', v_target, 'counted', false);
  end if;
  -- Un seul enregistrement à la fois par défi : l'ordre d'arrivée ne peut pas se mélanger.
  perform 1 from public.influencer_campaigns where id = c.id for update;
  insert into private.challenge_clicks(participation_id, device, ip_hash, country, agent)
    values (p.id, p_device, md5(p.id::text || v_ip), nullif(left(hdr->>'cf-ipcountry', 2), ''), v_agent)
    on conflict do nothing returning id into v_id;
  if v_id is null then
    update public.influencer_campaign_participations set clicks_refused = clicks_refused + 1 where id = p.id;
    return jsonb_build_object('target', v_target, 'counted', false);
  end if;
  update public.influencer_campaign_participations set clicks = clicks + 1 where id = p.id returning clicks into v_clicks;
  if exists (select 1 from public.influencer_campaign_tiers
             where campaign_id = c.id and status = 'open' and threshold_clicks <= v_clicks) then
    perform private.challenge_award(c.id);
  end if;
  return jsonb_build_object('target', v_target, 'counted', true);
end $function$;

-- 6. Liste publique.
create or replace function public.influencer_challenges_public()
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce(jsonb_agg(x.defi order by x.rang, x.deadline_at), '[]'::jsonb)
  from (
    select case when c.status = 'open' then 0 else 1 end as rang, c.deadline_at,
      jsonb_build_object(
        'id', c.id, 'title', c.title, 'brief', c.brief, 'shop', s.name, 'shop_slug', s.slug,
        'state', case when c.status = 'open' then 'open' else 'soon' end, 'deadline_at', c.deadline_at,
        'cover', case when c.cover_media_status = 'approved' then c.cover_media_path end,
        'participants', (select count(*) from public.influencer_campaign_participations p
          where p.campaign_id = c.id and p.status <> 'rejected'),
        'best_clicks', (select coalesce(max(p.clicks), 0) from public.influencer_campaign_participations p
          where p.campaign_id = c.id and p.status <> 'rejected'),
        'tiers', (select coalesce(jsonb_agg(jsonb_build_object(
            'clicks', t.threshold_clicks, 'reward_cents', t.reward_cents, 'status', t.status) order by t.threshold_clicks), '[]'::jsonb)
          from public.influencer_campaign_tiers t where t.campaign_id = c.id)
      ) as defi
    from public.influencer_campaigns c
    join public.shops s on s.id = c.shop_id
    where s.is_active and s.status = 'approved' and not s.is_demo and c.deadline_at > now()
      and (c.status = 'open' or (c.status = 'draft' and c.announced_at is not null))
    order by 1, c.deadline_at
    limit 50
  ) x;
$function$;

-- 7. Participer : tout compte VAlex, sans limite de participants.
create or replace function public.influencer_campaign_apply(p_campaign uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare c public.influencer_campaigns; f public.profiles; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into f from public.profiles where id = auth.uid();
  if not found or f.is_blocked then raise exception 'Votre compte ne peut pas participer.'; end if;
  select * into c from public.influencer_campaigns where id = p_campaign;
  if not found or c.deadline_at < now() or not (c.status = 'open' or (c.status = 'draft' and c.announced_at is not null)) then
    raise exception 'Ce défi n’est plus ouvert.';
  end if;
  if c.seller_id = auth.uid() then raise exception 'Vous ne pouvez pas participer à votre propre défi.'; end if;
  insert into public.influencer_campaign_participations(campaign_id, creator_id, display_name, link_code)
    values (c.id, auth.uid(),
      left(coalesce(nullif(trim(concat_ws(' ', f.first_name, left(f.last_name, 1) || '.')), ''), 'Participant'), 80),
      substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
    returning id into v_id;
  insert into public.influencer_campaign_audit(campaign_id, participation_id, actor, action)
    values (c.id, v_id, auth.uid(), 'creator_joined');
  return v_id;
exception when unique_violation then raise exception 'Vous participez déjà à ce défi.';
end $function$;

-- 8. Lien de la publication, demandé pour vérifier avant le paiement. Toute plateforme.
drop function if exists public.influencer_campaign_submit(uuid, text, timestamptz, boolean, text);
create or replace function public.influencer_campaign_set_video(p_participation uuid, p_url text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare p public.influencer_campaign_participations;
begin
  select * into p from public.influencer_campaign_participations where id = p_participation for update;
  if not found or p.creator_id is distinct from auth.uid() then raise exception 'Participation introuvable.'; end if;
  if p.status = 'rejected' then raise exception 'Cette participation a été refusée.'; end if;
  if p_url is null or length(p_url) > 500 or trim(p_url) !~* '^https://[a-z0-9.-]+\.[a-z]{2,}(/[^[:space:]]*)?$' then
    raise exception 'Collez un lien complet, qui commence par https://';
  end if;
  update public.influencer_campaign_participations
    set video_url = trim(p_url), status = 'submitted', updated_at = now() where id = p.id;
  insert into public.influencer_campaign_audit(campaign_id, participation_id, actor, action, detail)
    values (p.campaign_id, p.id, auth.uid(), 'video_submitted', jsonb_build_object('video_url', trim(p_url)));
end $function$;

-- 9. Création par une boutique : exactement trois paliers, à son choix.
create or replace function public.influencer_campaign_create(p_shop uuid, p_title text, p_brief text, p_deadline timestamptz, p_product uuid, p_cover_media_asset uuid, p_tiers jsonb)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid; t jsonb; v_clicks bigint; v_reward bigint; v_last_clicks bigint := 0; v_last_reward bigint := 0;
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
  if p_deadline is null or p_deadline < now()+interval '2 days' then raise exception 'La date limite doit être dans au moins 2 jours.'; end if;
  if p_tiers is null or jsonb_typeof(p_tiers)<>'array' or jsonb_array_length(p_tiers)<>3 then
    raise exception 'Un défi a trois paliers.';
  end if;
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
    v_clicks:=(t->>'clicks')::bigint;
    v_reward:=round((t->>'reward_gourdes')::numeric*100)::bigint;
    if v_clicks is null or v_clicks<10 or v_clicks>1000000 then raise exception 'Un palier va de 10 à 1 000 000 de clics.'; end if;
    if v_reward is null or v_reward<=0 then raise exception 'Chaque palier doit avoir une récompense.'; end if;
    if v_clicks<=v_last_clicks or v_reward<=v_last_reward then
      raise exception 'Chaque palier doit demander plus de clics et payer plus que le précédent.';
    end if;
    insert into public.influencer_campaign_tiers(campaign_id,threshold_clicks,reward_cents) values(v_id,v_clicks,v_reward);
    v_last_clicks:=v_clicks; v_last_reward:=v_reward;
  end loop;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(v_id,auth.uid(),'campaign_created',jsonb_build_object('tiers',p_tiers,'cover_media_asset_id',p_cover_media_asset));
  return v_id;
end $function$;

-- 10. Ouverture : le budget est réservé dans le portefeuille de la boutique.
create or replace function public.influencer_campaign_publish(p_campaign uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare c public.influencer_campaigns; v_reward bigint; v_fee bigint; v_total bigint; v_available bigint; r record;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or c.seller_id is distinct from auth.uid() then raise exception 'Défi introuvable.'; end if;
  if c.status<>'draft' then raise exception 'Ce défi n’est plus un brouillon.'; end if;
  if c.deadline_at<now()+interval '1 day' then raise exception 'La date limite est trop proche.'; end if;
  if not exists(select 1 from public.shops s where s.id=c.shop_id and s.owner_id=auth.uid()
    and s.status='approved' and s.is_active and not s.is_demo) then raise exception 'Boutique non éligible.'; end if;
  if c.product_id is not null and not exists(select 1 from public.products p
    where p.id=c.product_id and p.shop_id=c.shop_id and p.status='published' and not p.is_demo) then
    raise exception 'Le produit lié n’est plus publié ou disponible.';
  end if;
  select coalesce(sum(reward_cents),0), coalesce(sum(ceil(reward_cents*c.fee_bps/10000.0)),0)
    into v_reward, v_fee from public.influencer_campaign_tiers where campaign_id=c.id;
  if v_reward<=0 then raise exception 'Aucun palier rémunéré.'; end if;
  v_total:=v_reward+v_fee;
  select coalesce((select w.available_cents from public.wallet_accounts w where w.user_id=c.seller_id),0) into v_available;
  if v_available<v_total then
    raise exception 'Solde insuffisant : il faut % GDS dans votre portefeuille VAlex, il manque % GDS.',
      trim(to_char(v_total/100.0,'FM999999990.00')), trim(to_char((v_total-v_available)/100.0,'FM999999990.00'));
  end if;
  perform public.wallet_move(c.seller_id,v_total,'available','blocked','influencer-campaign:reserve:'||c.id,null,'Défi : budget et frais réservés');
  update public.influencer_campaigns set status='open',publish_fee_cents=0,reserved_cents=v_total,paid_cents=0,published_at=now(),updated_at=now()
  where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_published',jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'reserved_cents',v_total));
  for r in select creator_id from public.influencer_campaign_participations where campaign_id=c.id and status<>'rejected' loop
    perform public.notify_user(r.creator_id,'challenge','Le défi est ouvert',
      c.title||' : vos clics comptent à partir de maintenant.','challenge-open:'||c.id||':'||r.creator_id,
      jsonb_build_object('url','/#/defis-influenceur'));
  end loop;
  return jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'reserved_cents',v_total);
end $function$;

-- 11. Clôture : impossible tant que des gens participent et que la date n'est pas passée.
create or replace function public.influencer_campaign_close(p_campaign uuid)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare c public.influencer_campaigns; v_release bigint;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or (c.seller_id is distinct from auth.uid() and not public.is_admin()) then raise exception 'Défi introuvable.'; end if;
  if c.status<>'open' then raise exception 'Ce défi n’est pas ouvert.'; end if;
  if exists(select 1 from public.influencer_campaign_tiers where campaign_id=c.id and status='won') then
    raise exception 'Un gagnant attend son paiement.';
  end if;
  if c.deadline_at>now()
     and exists(select 1 from public.influencer_campaign_participations where campaign_id=c.id)
     and exists(select 1 from public.influencer_campaign_tiers where campaign_id=c.id and status='open') then
    raise exception 'Des personnes participent déjà : le budget reste réservé jusqu’à la date limite.';
  end if;
  v_release:=greatest(c.reserved_cents-c.paid_cents,0);
  if v_release>0 then
    perform public.wallet_move(c.seller_id,v_release,'blocked','available','influencer-campaign:release:'||c.id,null,'Défi : budget non utilisé rendu');
  end if;
  update public.influencer_campaign_tiers set status='cancelled' where campaign_id=c.id and status='open';
  update public.influencer_campaigns set status='closed',updated_at=now() where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_closed',jsonb_build_object('released_cents',v_release));
  return v_release;
end $function$;

-- 12. Administration : contrôle des clics, paiement, disqualification.
drop function if exists public.influencer_campaign_admin_record_views(uuid, bigint, bigint, boolean, boolean, text);
drop function if exists public.influencer_campaign_admin_pay_tier(uuid, bigint, boolean, boolean, text);

create or replace function public.influencer_campaign_admin_winners()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'tier_id',t.id,'title',c.title,'shop',s.name,'clicks_needed',t.threshold_clicks,'reward_cents',t.reward_cents,
      'claimed_at',t.claimed_at,'winner',p.display_name,'video_url',p.video_url,'clicks',p.clicks,'refused',p.clicks_refused,
      'countries',(select jsonb_object_agg(z.k,z.n) from (select coalesce(q.country,'?') k,count(*) n from private.challenge_clicks q where q.participation_id=p.id group by 1 order by 2 desc limit 6) z),
      'top_phone',(select jsonb_build_object('agent',q.agent,'n',count(*)) from private.challenge_clicks q where q.participation_id=p.id group by q.agent order by count(*) desc limit 1),
      'top_hour',(select max(z.n) from (select count(*) n from private.challenge_clicks q where q.participation_id=p.id group by date_trunc('hour',q.clicked_at)) z)
    ) order by t.claimed_at),'[]'::jsonb)
    from public.influencer_campaign_tiers t
    join public.influencer_campaigns c on c.id=t.campaign_id
    join public.shops s on s.id=c.shop_id
    join public.influencer_campaign_participations p on p.id=t.winner_participation_id
    where t.status='won');
end $function$;

create or replace function public.influencer_campaign_admin_pay_tier(p_tier uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations;
  v_fee bigint; v_total bigint;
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
  if c.reserved_cents-c.paid_cents<v_total then raise exception 'Budget réservé insuffisant.'; end if;
  perform public.ledger_post('influencer-campaign:tier-pay:'||t.id,'reward',v_total,
    jsonb_build_array(
      jsonb_build_object('account_id',public.wallet_account_for(c.seller_id),'bucket','blocked','amount_cents',-v_total),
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

create or replace function public.influencer_campaign_admin_forfeit_tier(p_tier uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations; v_next integer;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason))<10 then raise exception 'Un motif détaillé d’au moins 10 caractères est requis.'; end if;
  select * into t from public.influencer_campaign_tiers where id=p_tier;
  if not found then raise exception 'Palier introuvable.'; end if;
  select * into c from public.influencer_campaigns where id=t.campaign_id for update;
  select * into t from public.influencer_campaign_tiers where id=p_tier for update;
  if t.status<>'won' then raise exception 'Aucun gagnant en attente pour ce palier.'; end if;
  if c.status<>'open' then raise exception 'Le défi n’est plus ouvert.'; end if;
  select * into p from public.influencer_campaign_participations where id=t.winner_participation_id for update;
  update public.influencer_campaign_participations set status='rejected',review_note=trim(p_reason),updated_at=now() where id=p.id;
  update public.influencer_campaign_tiers set status='open',winner_participation_id=null,winner_creator_id=null,claimed_at=null
    where campaign_id=c.id and status='won' and winner_participation_id=p.id;
  insert into public.influencer_campaign_audit(campaign_id,tier_id,participation_id,actor,action,detail)
  values(c.id,t.id,p.id,auth.uid(),'tier_winner_forfeited',jsonb_build_object('reason',trim(p_reason)));
  perform public.notify_user(p.creator_id,'challenge','Participation refusée',trim(p_reason),'challenge-refused:'||p.id,
    jsonb_build_object('url','/#/defis-influenceur'));
  -- Le palier passe à la personne suivante si elle a déjà assez de clics.
  v_next:=private.challenge_award(c.id);
  return case when v_next>0 then 'next_winner' else 'reopened' end;
end $function$;

-- 13. Droits.
revoke all on function public.challenge_link(text), public.challenge_click(text, text), public.influencer_challenges_public(),
  public.influencer_campaign_set_video(uuid, text), public.influencer_campaign_admin_winners(),
  public.influencer_campaign_admin_pay_tier(uuid, text) from public, anon;
grant execute on function public.challenge_link(text), public.challenge_click(text, text), public.influencer_challenges_public()
  to anon, authenticated, service_role;
grant execute on function public.influencer_campaign_set_video(uuid, text), public.influencer_campaign_admin_winners(),
  public.influencer_campaign_admin_pay_tier(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
