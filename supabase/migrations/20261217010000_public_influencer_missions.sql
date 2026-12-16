-- VAlex Public Influencer Missions — one mission, one winner, one 5% fee.
-- Kept separate from the tiered Influencer Challenges module.
-- Amounts are stored in cents. The reserved amount equals the advertised total reward.

create table if not exists public.influencer_public_missions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  title text not null check (char_length(trim(title)) between 5 and 120),
  brief text not null check (char_length(trim(brief)) between 20 and 5000),
  conditions text not null default '',
  platforms text[] not null check (
    cardinality(platforms) between 1 and 3
    and platforms <@ array['tiktok','youtube','facebook']::text[]
  ),
  reward_cents bigint not null check (reward_cents > 0),
  target_views bigint not null check (target_views > 0),
  deadline_at timestamptz not null,
  fee_bps integer not null default 500 check (fee_bps = 500),
  reserved_cents bigint not null default 0 check (reserved_cents >= 0),
  paid_cents bigint not null default 0 check (paid_cents >= 0),
  status text not null default 'draft'
    check (status in ('draft','published','completed','cancelled','expired')),
  first_video_submitted_at timestamptz,
  winner_video_id uuid,
  winner_reached_at timestamptz,
  terms_revision integer not null default 1 check (terms_revision > 0),
  published_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deadline_at > created_at),
  check (paid_cents <= reserved_cents)
);

create index if not exists influencer_public_missions_public_idx
  on public.influencer_public_missions(status, deadline_at, created_at desc);
create index if not exists influencer_public_missions_seller_idx
  on public.influencer_public_missions(seller_id, created_at desc);

create table if not exists public.influencer_public_mission_videos (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.influencer_public_missions(id) on delete restrict,
  creator_id uuid not null references public.profiles(id) on delete restrict,
  platform text not null check (platform in ('tiktok','youtube','facebook')),
  video_url text not null check (char_length(video_url) between 12 and 1000),
  platform_video_id text,
  submitted_at timestamptz not null default now(),
  video_published_at timestamptz,
  views_latest bigint not null default 0 check (views_latest >= 0),
  views_checked_at timestamptz,
  is_public boolean,
  owner_matches boolean,
  target_reached_at timestamptz,
  status text not null default 'submitted'
    check (status in ('submitted','under_review','disputed','rejected','approved','paid','expired')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists influencer_public_mission_video_url_unique
  on public.influencer_public_mission_videos(mission_id, platform, video_url);
create unique index if not exists influencer_public_mission_platform_video_unique
  on public.influencer_public_mission_videos(platform, platform_video_id)
  where platform_video_id is not null;
create index if not exists influencer_public_mission_videos_mission_idx
  on public.influencer_public_mission_videos(mission_id, status, target_reached_at, submitted_at);
create index if not exists influencer_public_mission_videos_creator_idx
  on public.influencer_public_mission_videos(creator_id, submitted_at desc);

alter table public.influencer_public_missions
  add constraint influencer_public_missions_winner_video_fk
  foreign key (winner_video_id) references public.influencer_public_mission_videos(id)
  on delete restrict;

create table if not exists public.influencer_public_mission_view_snapshots (
  id bigserial primary key,
  video_id uuid not null references public.influencer_public_mission_videos(id) on delete restrict,
  views bigint not null check (views >= 0),
  is_public boolean not null,
  owner_matches boolean not null,
  observed_at timestamptz not null default now(),
  provider text not null default 'manual'
    check (provider in ('manual','youtube','tiktok','facebook'))
);

create index if not exists influencer_public_mission_snapshots_video_idx
  on public.influencer_public_mission_view_snapshots(video_id, observed_at desc);

create table if not exists public.influencer_public_mission_audit (
  id bigserial primary key,
  mission_id uuid not null references public.influencer_public_missions(id) on delete restrict,
  video_id uuid references public.influencer_public_mission_videos(id) on delete restrict,
  actor_id uuid,
  action text not null,
  before_data jsonb not null default '{}'::jsonb,
  after_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.influencer_public_missions enable row level security;
alter table public.influencer_public_mission_videos enable row level security;
alter table public.influencer_public_mission_view_snapshots enable row level security;
alter table public.influencer_public_mission_audit enable row level security;

revoke all on public.influencer_public_missions, public.influencer_public_mission_videos,
  public.influencer_public_mission_view_snapshots, public.influencer_public_mission_audit
  from public, anon, authenticated;

grant select on public.influencer_public_missions to anon, authenticated;
grant select on public.influencer_public_mission_videos to authenticated;

drop policy if exists influencer_public_missions_read on public.influencer_public_missions;
create policy influencer_public_missions_read on public.influencer_public_missions
for select to anon, authenticated
using (
  status in ('published','completed','expired')
  or seller_id = auth.uid()
);

drop policy if exists influencer_public_mission_videos_read on public.influencer_public_mission_videos;
create policy influencer_public_mission_videos_read on public.influencer_public_mission_videos
for select to authenticated
using (
  creator_id = auth.uid()
  or exists (
    select 1 from public.influencer_public_missions m
    where m.id = mission_id and m.seller_id = auth.uid()
  )
  or public.is_admin()
  or public.is_moderator()
);

revoke all on public.influencer_public_mission_view_snapshots,
  public.influencer_public_mission_audit from public, anon, authenticated;

create or replace function public.influencer_public_mission_create(
  p_shop_id uuid,
  p_title text,
  p_brief text,
  p_conditions text,
  p_product_id uuid,
  p_reward_cents bigint,
  p_target_views bigint,
  p_platforms text[],
  p_deadline_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'Connectez-vous pour créer une mission.'; end if;
  if p_deadline_at is null or p_deadline_at <= now() then
    raise exception 'La date limite doit être dans le futur.';
  end if;
  if p_reward_cents is null or p_reward_cents <= 0 then
    raise exception 'La récompense doit être supérieure à zéro.';
  end if;
  if p_target_views is null or p_target_views <= 0 then
    raise exception 'L’objectif de vues doit être supérieur à zéro.';
  end if;
  if coalesce(array_length(p_platforms,1),0) not between 1 and 3
     or exists(select 1 from unnest(p_platforms) x where x not in ('tiktok','youtube','facebook'))
     or (select count(distinct x) from unnest(p_platforms) x) <> array_length(p_platforms,1) then
    raise exception 'Choisissez une à trois plateformes prises en charge.';
  end if;
  if char_length(trim(coalesce(p_title,''))) not between 5 and 120
     or char_length(trim(coalesce(p_brief,''))) not between 20 and 5000
     or char_length(coalesce(p_conditions,'')) > 10000 then
    raise exception 'Le titre, le brief ou les conditions ne sont pas valides.';
  end if;
  if not exists (
    select 1 from public.shops s
    where s.id=p_shop_id and s.owner_id=v_user
      and s.status::text='approved' and s.is_active=true and s.is_demo=false
  ) then
    raise exception 'La boutique doit vous appartenir, être approuvée et active.';
  end if;
  if p_product_id is not null and not exists (
    select 1 from public.products p
    where p.id=p_product_id and p.shop_id=p_shop_id
      and p.status::text='published' and p.is_demo=false
  ) then
    raise exception 'Le produit doit être publié dans cette boutique.';
  end if;

  insert into public.influencer_public_missions(
    shop_id,seller_id,product_id,title,brief,conditions,platforms,
    reward_cents,target_views,deadline_at
  ) values (
    p_shop_id,v_user,p_product_id,trim(p_title),trim(p_brief),
    coalesce(p_conditions,''),p_platforms,p_reward_cents,p_target_views,p_deadline_at
  ) returning id into v_id;

  insert into public.influencer_public_mission_audit(mission_id,actor_id,action,after_data)
  values(v_id,v_user,'created',jsonb_build_object(
    'reward_cents',p_reward_cents,'target_views',p_target_views,
    'platforms',p_platforms,'deadline_at',p_deadline_at
  ));
  return v_id;
end;
$function$;

create or replace function public.influencer_public_mission_edit(
  p_mission_id uuid,
  p_title text,
  p_brief text,
  p_conditions text,
  p_product_id uuid,
  p_reward_cents bigint,
  p_target_views bigint,
  p_platforms text[],
  p_deadline_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := auth.uid();
  v_m public.influencer_public_missions%rowtype;
  v_diff bigint;
  v_next_revision integer;
begin
  if v_user is null then raise exception 'Connectez-vous pour modifier la mission.'; end if;
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found or v_m.seller_id<>v_user then raise exception 'Mission introuvable.'; end if;
  if v_m.status not in ('draft','published') or v_m.first_video_submitted_at is not null then
    raise exception 'Les conditions sont verrouillées dès la première soumission de vidéo.';
  end if;
  if p_deadline_at is null or p_deadline_at<=now() or p_reward_cents is null or p_reward_cents<=0
     or p_target_views is null or p_target_views<=0
     or char_length(trim(coalesce(p_title,''))) not between 5 and 120
     or char_length(trim(coalesce(p_brief,''))) not between 20 and 5000
     or char_length(coalesce(p_conditions,''))>10000
     or coalesce(array_length(p_platforms,1),0) not between 1 and 3
     or exists(select 1 from unnest(p_platforms) x where x not in ('tiktok','youtube','facebook'))
     or (select count(distinct x) from unnest(p_platforms) x)<>array_length(p_platforms,1) then
    raise exception 'Les nouveaux paramètres de mission ne sont pas valides.';
  end if;
  if p_product_id is not null and not exists(
    select 1 from public.products p where p.id=p_product_id and p.shop_id=v_m.shop_id
      and p.status::text='published' and p.is_demo=false
  ) then raise exception 'Le produit doit être publié dans cette boutique.'; end if;

  v_diff:=p_reward_cents-v_m.reward_cents;
  v_next_revision:=v_m.terms_revision+1;
  if v_m.status='published' and v_diff>0 then
    perform public.wallet_move(v_user,v_diff,'available','blocked',
      'public-mission:edit-reserve:'||v_m.id::text||':'||v_next_revision::text,
      null,'Ajustement de réserve avant première participation.');
  elsif v_m.status='published' and v_diff<0 then
    perform public.wallet_move(v_user,abs(v_diff),'blocked','available',
      'public-mission:edit-release:'||v_m.id::text||':'||v_next_revision::text,
      null,'Libération de réserve avant première participation.');
  end if;

  update public.influencer_public_missions
  set title=trim(p_title),brief=trim(p_brief),conditions=coalesce(p_conditions,''),
      product_id=p_product_id,reward_cents=p_reward_cents,target_views=p_target_views,
      platforms=p_platforms,deadline_at=p_deadline_at,
      reserved_cents=case when status='published' then p_reward_cents else 0 end,
      terms_revision=v_next_revision,updated_at=now()
  where id=v_m.id;

  insert into public.influencer_public_mission_audit(mission_id,actor_id,action,before_data,after_data)
  values(v_m.id,v_user,'terms_updated',
    jsonb_build_object('reward_cents',v_m.reward_cents,'target_views',v_m.target_views,
      'platforms',v_m.platforms,'deadline_at',v_m.deadline_at,'terms_revision',v_m.terms_revision),
    jsonb_build_object('reward_cents',p_reward_cents,'target_views',p_target_views,
      'platforms',p_platforms,'deadline_at',p_deadline_at,'terms_revision',v_next_revision)
  );
  return jsonb_build_object('status','updated','terms_revision',v_next_revision,'reserved_cents',
    case when v_m.status='published' then p_reward_cents else 0 end);
end;
$function$;

create or replace function public.influencer_public_mission_publish(p_mission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := auth.uid();
  v_m public.influencer_public_missions%rowtype;
begin
  if v_user is null then raise exception 'Connectez-vous pour publier la mission.'; end if;
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found or v_m.seller_id<>v_user then raise exception 'Mission introuvable.'; end if;
  if v_m.status='published' then
    return jsonb_build_object('status','published','reserved_cents',v_m.reserved_cents);
  end if;
  if v_m.status<>'draft' then raise exception 'Cette mission ne peut plus être publiée.'; end if;
  if v_m.deadline_at<=now() then raise exception 'La date limite est déjà dépassée.'; end if;
  if not exists(select 1 from public.shops s where s.id=v_m.shop_id
    and s.owner_id=v_user and s.status::text='approved' and s.is_active and not s.is_demo) then
    raise exception 'La boutique doit rester approuvée et active.';
  end if;

  perform public.wallet_move(v_user,v_m.reward_cents,'available','blocked',
    'public-mission:reserve:'||v_m.id::text,null,'Réserve de mission publique VAlex.');
  update public.influencer_public_missions
  set status='published',reserved_cents=reward_cents,published_at=now(),updated_at=now()
  where id=v_m.id;

  insert into public.influencer_public_mission_audit(mission_id,actor_id,action,after_data)
  values(v_m.id,v_user,'published',jsonb_build_object(
    'reserved_cents',v_m.reward_cents,'valex_fee_bps',500,
    'creator_net_cents',v_m.reward_cents-round(v_m.reward_cents*0.05)
  ));
  return jsonb_build_object('status','published','reserved_cents',v_m.reward_cents,
    'valex_fee_bps',500,'commission_included',true);
end;
$function$;

create or replace function public.influencer_public_mission_cancel(p_mission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid:=auth.uid();
  v_m public.influencer_public_missions%rowtype;
begin
  if v_user is null then raise exception 'Connectez-vous pour annuler la mission.'; end if;
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found or v_m.seller_id<>v_user then raise exception 'Mission introuvable.'; end if;
  if v_m.status='cancelled' then return jsonb_build_object('status','cancelled'); end if;
  if v_m.status not in ('draft','published') or v_m.first_video_submitted_at is not null then
    raise exception 'Une mission ne peut plus être annulée après la première soumission de vidéo.';
  end if;
  if v_m.status='published' and v_m.reserved_cents>0 then
    perform public.wallet_move(v_user,v_m.reserved_cents,'blocked','available',
      'public-mission:cancel-refund:'||v_m.id::text,null,'Annulation avant toute soumission vidéo.');
  end if;
  update public.influencer_public_missions set status='cancelled',settled_at=now(),
    reserved_cents=0,updated_at=now() where id=v_m.id;
  insert into public.influencer_public_mission_audit(mission_id,actor_id,action,before_data,after_data)
  values(v_m.id,v_user,'cancelled',jsonb_build_object('reserved_cents',v_m.reserved_cents),
    jsonb_build_object('refund_cents',v_m.reserved_cents,'fee_cents',0));
  return jsonb_build_object('status','cancelled','refund_cents',v_m.reserved_cents);
end;
$function$;

create or replace function public.influencer_public_mission_submit(
  p_mission_id uuid,
  p_platform text,
  p_video_url text,
  p_video_published_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid:=auth.uid();
  v_m public.influencer_public_missions%rowtype;
  v_p public.profiles%rowtype;
  v_video uuid;
  v_host_ok boolean:=false;
begin
  if v_user is null then raise exception 'Connectez-vous pour soumettre une vidéo.'; end if;
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found or v_m.status<>'published' or v_m.deadline_at<=now() then
    raise exception 'Cette mission n’accepte plus de vidéo.';
  end if;
  if v_m.seller_id=v_user then raise exception 'Vous ne pouvez pas participer à votre propre mission.'; end if;
  if not (p_platform=any(v_m.platforms)) then raise exception 'Cette plateforme ne fait pas partie de la mission.'; end if;
  if p_video_published_at is null or p_video_published_at>now() or p_video_published_at>v_m.deadline_at
     or p_video_published_at<v_m.published_at then
    raise exception 'La vidéo doit avoir été publiée avant la date limite de la mission.';
  end if;
  if p_video_url is null or char_length(trim(p_video_url)) not between 12 and 1000 then
    raise exception 'Lien vidéo invalide.';
  end if;
  v_host_ok:=case p_platform
    when 'tiktok' then p_video_url ~* '^https://([a-z0-9-]+\.)*(tiktok\.com|vt\.tiktok\.com)/'
    when 'youtube' then p_video_url ~* '^https://([a-z0-9-]+\.)*(youtube\.com|youtu\.be)/'
    when 'facebook' then p_video_url ~* '^https://([a-z0-9-]+\.)*(facebook\.com|fb\.watch)/'
    else false end;
  if not v_host_ok then raise exception 'Le lien ne correspond pas à la plateforme choisie.'; end if;

  select * into v_p from public.profiles where id=v_user and not is_blocked;
  if not found or v_p.age is null or v_p.age<16
    or nullif(trim(coalesce(v_p.first_name,'')),'') is null
    or nullif(trim(coalesce(v_p.last_name,'')),'') is null
    or nullif(trim(coalesce(v_p.phone,'')),'') is null
    or nullif(trim(coalesce(v_p.avatar_url,'')),'') is null
    or not exists(select 1 from public.buyer_wallet_payout_methods pm where pm.user_id=v_user) then
    raise exception 'Complétez votre profil (âge 16+, nom, téléphone, photo et moyen de retrait) avant de participer.';
  end if;

  insert into public.influencer_public_mission_videos(
    mission_id,creator_id,platform,video_url,video_published_at,status
  ) values(
    v_m.id,v_user,p_platform,trim(p_video_url),p_video_published_at,'submitted'
  ) returning id into v_video;

  update public.influencer_public_missions
  set first_video_submitted_at=coalesce(first_video_submitted_at,now()),updated_at=now()
  where id=v_m.id;

  insert into public.influencer_public_mission_audit(mission_id,video_id,actor_id,action,after_data)
  values(v_m.id,v_video,v_user,'video_submitted',jsonb_build_object(
    'platform',p_platform,'video_url',trim(p_video_url),
    'video_published_at',p_video_published_at
  ));
  perform public.notify_user(v_m.seller_id,'public_mission_video_submitted',
    'Nouvelle vidéo soumise','Une vidéo a été soumise pour votre mission « '||v_m.title||' ».',
    'public-mission-video:'||v_video::text,
    jsonb_build_object('mission_id',v_m.id,'video_id',v_video,'url','/#/missions-publiques'));
  return v_video;
end;
$function$;

create or replace function public.influencer_public_mission_record_views(
  p_video_id uuid,
  p_views bigint,
  p_is_public boolean,
  p_owner_matches boolean,
  p_video_published_at timestamptz,
  p_provider text default 'manual'
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_video public.influencer_public_mission_videos%rowtype;
  v_m public.influencer_public_missions%rowtype;
  v_reached boolean:=false;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Cette opération est réservée au suivi serveur.' using errcode='42501';
  end if;
  if p_views is null or p_views<0 or p_views>100000000000
     or p_is_public is null or p_owner_matches is null
     or p_video_published_at is null
     or p_provider not in ('manual','youtube','tiktok','facebook') then
    raise exception 'Les données statistiques ne sont pas valides.';
  end if;

  select * into v_video from public.influencer_public_mission_videos
  where id=p_video_id for update;
  if not found then raise exception 'Vidéo introuvable.'; end if;
  select * into v_m from public.influencer_public_missions
  where id=v_video.mission_id for update;
  if v_video.status in ('rejected','paid','expired') or v_m.status<>'published' then
    return jsonb_build_object('status','ignored');
  end if;

  insert into public.influencer_public_mission_view_snapshots(
    video_id,views,is_public,owner_matches,provider
  ) values(p_video_id,p_views,p_is_public,p_owner_matches,p_provider);

  v_reached:=p_is_public and p_owner_matches
    and p_video_published_at>=v_m.published_at
    and p_video_published_at<=v_m.deadline_at
    and now()<=v_m.deadline_at
    and p_views>=v_m.target_views;

  update public.influencer_public_mission_videos
  set views_latest=p_views,views_checked_at=now(),is_public=p_is_public,
      owner_matches=p_owner_matches,video_published_at=p_video_published_at,
      target_reached_at=case when v_reached then coalesce(target_reached_at,now()) else target_reached_at end,
      status=case when v_reached and status='submitted' then 'under_review' else status end,
      updated_at=now()
  where id=p_video_id;

  if v_reached and v_video.target_reached_at is null then
    insert into public.influencer_public_mission_audit(mission_id,video_id,action,after_data)
    values(v_m.id,p_video_id,'target_first_observed',jsonb_build_object(
      'views',p_views,'target_views',v_m.target_views,'observed_at',now(),'provider',p_provider
    ));
    perform public.notify_user(v_m.seller_id,'public_mission_target_reached',
      'Objectif de vues atteint','Une vidéo de votre mission a atteint l’objectif de vues et attend la validation VAlex.',
      'public-mission-target:'||p_video_id::text,
      jsonb_build_object('mission_id',v_m.id,'video_id',p_video_id,'url','/#/missions-publiques'));
  end if;
  return jsonb_build_object('status',case when v_reached then 'target_reached_waiting_review' else 'updated' end,
    'target_reached_at',case when v_reached then coalesce(v_video.target_reached_at,now()) else null end);
end;
$function$;

create or replace function private.influencer_public_mission_resolve_winner(p_mission_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_m public.influencer_public_missions%rowtype;
  v_w public.influencer_public_mission_videos%rowtype;
  v_fee bigint;
  v_net bigint;
  v_creator_account uuid;
  v_seller_account uuid;
  v_revenue_account uuid;
  v_lines jsonb;
begin
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found or v_m.status<>'published' then return false; end if;

  select * into v_w
  from public.influencer_public_mission_videos v
  where v.mission_id=v_m.id and v.status='approved'
    and v.target_reached_at is not null and v.target_reached_at<=v_m.deadline_at
  order by v.target_reached_at,v.submitted_at,v.id
  limit 1 for update;

  if not found then return false; end if;

  if exists(
    select 1 from public.influencer_public_mission_videos x
    where x.mission_id=v_m.id and x.target_reached_at is not null
      and (x.target_reached_at,x.submitted_at,x.id)<(v_w.target_reached_at,v_w.submitted_at,v_w.id)
      and x.status in ('submitted','under_review','disputed','approved')
  ) then
    return false;
  end if;

  v_fee:=round(v_m.reward_cents::numeric*500/10000)::bigint;
  v_net:=v_m.reward_cents-v_fee;
  v_creator_account:=public.wallet_account_for(v_w.creator_id);
  v_seller_account:=public.wallet_account_for(v_m.seller_id);
  v_revenue_account:=public.platform_account('valex_revenue');
  if v_creator_account is null or v_seller_account is null or (v_fee>0 and v_revenue_account is null) then
    raise exception 'Les comptes comptables de la mission ne sont pas disponibles.';
  end if;

  v_lines:=jsonb_build_array(
    jsonb_build_object('account_id',v_seller_account,'bucket','blocked','amount_cents',-v_m.reserved_cents),
    jsonb_build_object('account_id',v_creator_account,'bucket','available','amount_cents',v_net)
  );
  if v_fee>0 then
    v_lines:=v_lines||jsonb_build_array(
      jsonb_build_object('account_id',v_revenue_account,'bucket','available','amount_cents',v_fee)
    );
  end if;

  perform public.ledger_post(
    'public-mission:payout:'||v_m.id::text,'reward',v_m.reserved_cents,v_lines,
    null,null,'Récompense mission publique VAlex',null
  );

  update public.influencer_public_mission_videos
  set status='paid',paid_at=now(),reviewed_at=coalesce(reviewed_at,now()),updated_at=now()
  where id=v_w.id;
  update public.influencer_public_missions
  set status='completed',winner_video_id=v_w.id,winner_reached_at=v_w.target_reached_at,
      paid_cents=reserved_cents,settled_at=now(),updated_at=now()
  where id=v_m.id;

  insert into public.influencer_public_mission_audit(mission_id,video_id,action,after_data)
  values(v_m.id,v_w.id,'winner_paid',jsonb_build_object(
    'reward_total_cents',v_m.reserved_cents,'creator_net_cents',v_net,
    'valex_fee_cents',v_fee,'fee_bps',500,'target_reached_at',v_w.target_reached_at
  ));
  perform public.notify_user(v_w.creator_id,'public_mission_reward_paid',
    'Récompense créditée','Votre récompense nette a été créditée sur votre portefeuille VAlex.',
    'public-mission-paid:'||v_m.id::text,
    jsonb_build_object('mission_id',v_m.id,'amount_cents',v_net,'url','/#/portefeuille'));
  perform public.notify_user(v_m.seller_id,'public_mission_winner_confirmed',
    'Gagnant confirmé','Le gagnant de votre mission « '||v_m.title||' » a été confirmé.',
    'public-mission-winner:'||v_m.id::text,
    jsonb_build_object('mission_id',v_m.id,'video_id',v_w.id,'url','/#/missions-publiques'));
  return true;
end;
$function$;

create or replace function public.influencer_public_mission_review(
  p_video_id uuid,
  p_approved boolean,
  p_views bigint,
  p_is_public boolean,
  p_owner_matches boolean,
  p_video_published_at timestamptz,
  p_note text
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid:=auth.uid();
  v_video public.influencer_public_mission_videos%rowtype;
  v_m public.influencer_public_missions%rowtype;
  v_paid boolean:=false;
begin
  if v_user is null or not (public.is_admin() or public.is_moderator()) then
    raise exception 'Accès réservé aux modérateurs VAlex avec MFA.' using errcode='42501';
  end if;
  if p_approved is null or p_views is null or p_views<0 or p_views>100000000000
    or p_is_public is null or p_owner_matches is null or p_video_published_at is null
    or char_length(trim(coalesce(p_note,'')))<5 or char_length(p_note)>500 then
    raise exception 'Renseignez les vérifications et un motif de décision de 5 à 500 caractères.';
  end if;

  select * into v_video from public.influencer_public_mission_videos
  where id=p_video_id for update;
  if not found or v_video.status not in ('submitted','under_review','disputed','approved') then
    raise exception 'Cette vidéo ne peut plus être modérée.';
  end if;
  select * into v_m from public.influencer_public_missions
  where id=v_video.mission_id for update;
  if v_m.status<>'published' then raise exception 'La mission n’est plus ouverte au règlement.'; end if;

  insert into public.influencer_public_mission_view_snapshots(
    video_id,views,is_public,owner_matches,provider
  ) values(p_video_id,p_views,p_is_public,p_owner_matches,'manual');

  if not p_approved then
    update public.influencer_public_mission_videos
    set status='rejected',views_latest=p_views,views_checked_at=now(),
        is_public=p_is_public,owner_matches=p_owner_matches,
        video_published_at=p_video_published_at,review_note=trim(p_note),
        reviewed_by=v_user,reviewed_at=now(),updated_at=now()
    where id=p_video_id;
  else
    if not p_is_public or not p_owner_matches or p_video_published_at<v_m.published_at
      or p_video_published_at>v_m.deadline_at or p_views<v_m.target_views then
      raise exception 'La vidéo ne satisfait pas les critères publics, de propriété, de date ou de vues.';
    end if;
    update public.influencer_public_mission_videos
    set status='approved',views_latest=p_views,views_checked_at=now(),
        is_public=true,owner_matches=true,video_published_at=p_video_published_at,
        target_reached_at=coalesce(target_reached_at,now()),review_note=trim(p_note),
        reviewed_by=v_user,reviewed_at=now(),updated_at=now()
    where id=p_video_id;
  end if;

  insert into public.influencer_public_mission_audit(
    mission_id,video_id,actor_id,action,before_data,after_data
  ) values(v_m.id,p_video_id,v_user,
    case when p_approved then 'video_approved' else 'video_rejected' end,
    jsonb_build_object('status',v_video.status,'views',v_video.views_latest),
    jsonb_build_object('approved',p_approved,'views',p_views,'is_public',p_is_public,
      'owner_matches',p_owner_matches,'video_published_at',p_video_published_at,'note',trim(p_note))
  );

  v_paid:=private.influencer_public_mission_resolve_winner(v_m.id);
  if not v_paid and v_m.deadline_at<=now() then
    perform public.influencer_public_mission_expire(v_m.id);
  end if;
  return jsonb_build_object('status',case when v_paid then 'paid' when p_approved then 'approved_waiting_priority' else 'rejected' end);
end;
$function$;

create or replace function public.influencer_public_mission_expire(p_mission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid:=auth.uid();
  v_m public.influencer_public_missions%rowtype;
  v_fee bigint;
  v_net bigint;
  v_seller_account uuid;
  v_revenue_account uuid;
  v_lines jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    if v_user is null then raise exception 'Connectez-vous pour clôturer la mission.'; end if;
  end if;
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if not found then raise exception 'Mission introuvable.'; end if;
  if coalesce(auth.role(),'')<>'service_role' and v_m.seller_id<>v_user
    and not public.is_admin() and not public.is_moderator() then
    raise exception 'Seul le vendeur peut clôturer cette mission.';
  end if;
  if v_m.status in ('completed','cancelled','expired') then
    return jsonb_build_object('status',v_m.status);
  end if;
  if v_m.status<>'published' or v_m.deadline_at>now() then
    raise exception 'La mission est encore en cours.';
  end if;

  perform private.influencer_public_mission_resolve_winner(v_m.id);
  select * into v_m from public.influencer_public_missions where id=p_mission_id for update;
  if v_m.status='completed' then return jsonb_build_object('status','completed'); end if;

  if exists(
    select 1 from public.influencer_public_mission_videos v
    where v.mission_id=v_m.id and v.target_reached_at is not null
      and v.target_reached_at<=v_m.deadline_at
      and v.status in ('submitted','under_review','disputed','approved')
  ) then
    return jsonb_build_object('status','awaiting_moderation');
  end if;

  v_fee:=round(v_m.reserved_cents::numeric*500/10000)::bigint;
  v_net:=v_m.reserved_cents-v_fee;
  v_seller_account:=public.wallet_account_for(v_m.seller_id);
  v_revenue_account:=public.platform_account('valex_revenue');
  if v_seller_account is null or (v_fee>0 and v_revenue_account is null) then
    raise exception 'Les comptes comptables de la mission ne sont pas disponibles.';
  end if;
  v_lines:=jsonb_build_array(
    jsonb_build_object('account_id',v_seller_account,'bucket','blocked','amount_cents',-v_m.reserved_cents),
    jsonb_build_object('account_id',v_seller_account,'bucket','available','amount_cents',v_net)
  );
  if v_fee>0 then
    v_lines:=v_lines||jsonb_build_array(
      jsonb_build_object('account_id',v_revenue_account,'bucket','available','amount_cents',v_fee)
    );
  end if;
  perform public.ledger_post(
    'public-mission:expire:'||v_m.id::text,'refund',v_m.reserved_cents,v_lines,
    null,null,'Clôture sans gagnant : remboursement vendeur net à 95%.',null
  );
  update public.influencer_public_mission_videos
  set status='expired',updated_at=now()
  where mission_id=v_m.id and status in ('submitted','under_review','disputed','approved');
  update public.influencer_public_missions
  set status='expired',paid_cents=reserved_cents,settled_at=now(),updated_at=now()
  where id=v_m.id;
  insert into public.influencer_public_mission_audit(mission_id,actor_id,action,after_data)
  values(v_m.id,v_user,'expired_without_winner',jsonb_build_object(
    'seller_refund_cents',v_net,'valex_fee_cents',v_fee,'reserved_cents',v_m.reserved_cents
  ));
  perform public.notify_user(v_m.seller_id,'public_mission_expired_refund',
    'Mission expirée','Aucun gagnant n’a été confirmé. Le remboursement net a été crédité sur votre portefeuille VAlex.',
    'public-mission-expired:'||v_m.id::text,
    jsonb_build_object('mission_id',v_m.id,'refund_cents',v_net,'url','/#/portefeuille'));
  return jsonb_build_object('status','expired','refund_cents',v_net,'valex_fee_cents',v_fee);
end;
$function$;

create or replace function private.influencer_public_mission_expire_due(p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_mission_id uuid;
  v_count integer:=0;
begin
  -- This private function is executable only by trusted backend roles / the
  -- database-owned pg_cron job. It marks the current transaction as service_role
  -- only for the internal public settlement function.
  perform set_config('request.jwt.claim.role','service_role',true);

  for v_mission_id in
    select m.id
    from public.influencer_public_missions m
    where m.status='published'
      and m.deadline_at<=now()
      and not exists(
        select 1
        from public.influencer_public_mission_videos v
        where v.mission_id=m.id
          and v.target_reached_at is not null
          and v.target_reached_at<=m.deadline_at
          and v.status in ('submitted','under_review','disputed','approved')
      )
    order by m.deadline_at,m.id
    limit greatest(1,least(coalesce(p_limit,100),500))
    for update of m skip locked
  loop
    perform public.influencer_public_mission_expire(v_mission_id);
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$function$;

revoke all on function private.influencer_public_mission_expire_due(integer)
  from public,anon,authenticated;
grant execute on function private.influencer_public_mission_expire_due(integer)
  to service_role;

-- Supabase has pg_cron enabled. If this migration is run in a disposable
-- PostgreSQL fixture without the extension, the schema/function is still valid
-- and this scheduling block is skipped.
do $schedule$
declare
  v_job_id bigint;
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    execute 'select jobid from cron.job where jobname = $1'
      into v_job_id using 'valex-public-missions-expiry';
    if v_job_id is not null then
      execute 'select cron.unschedule($1)' using v_job_id;
    end if;
    execute 'select cron.schedule($1,$2,$3)'
      into v_job_id
      using 'valex-public-missions-expiry',
            '*/5 * * * *',
            'select private.influencer_public_mission_expire_due(100);';
  end if;
end;
$schedule$;

comment on function private.influencer_public_mission_expire_due(integer) is
  'Scheduled every five minutes by pg_cron. Expires due public missions and settles only when no deadline-qualified video is awaiting human moderation.';

create or replace function public.influencer_public_mission_moderation_queue()
returns table(
  video_id uuid,mission_id uuid,creator_id uuid,creator_name text,
  mission_title text,platform text,video_url text,video_published_at timestamptz,
  status text,views_latest bigint,views_checked_at timestamptz,
  target_views bigint,deadline_at timestamptz,target_reached_at timestamptz,
  submitted_at timestamptz,review_note text
)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
begin
  if not (public.is_admin() or public.is_moderator()) then
    raise exception 'Accès réservé aux modérateurs VAlex avec MFA.' using errcode='42501';
  end if;
  return query
  select v.id,v.mission_id,v.creator_id,
    trim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')),
    m.title,v.platform,v.video_url,v.video_published_at,v.status,v.views_latest,
    v.views_checked_at,m.target_views,m.deadline_at,v.target_reached_at,
    v.submitted_at,v.review_note
  from public.influencer_public_mission_videos v
  join public.influencer_public_missions m on m.id=v.mission_id
  left join public.profiles p on p.id=v.creator_id
  where m.status='published' and v.status in ('submitted','under_review','disputed','approved')
  order by v.target_reached_at nulls last,v.submitted_at asc
  limit 500;
end;
$function$;

create or replace function public.influencer_public_mission_audit_list(p_mission_id uuid)
returns setof public.influencer_public_mission_audit
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
begin
  if not public.is_admin() then
    raise exception 'Le journal de mission est réservé à l’administrateur principal avec MFA.' using errcode='42501';
  end if;
  return query select * from public.influencer_public_mission_audit
    where mission_id=p_mission_id order by created_at desc,id desc limit 1000;
end;
$function$;

-- Public RPC reads for discovery and personal mission history.
create or replace function public.influencer_public_mission_list(p_limit integer default 60)
returns setof public.influencer_public_missions
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
  select m.* from public.influencer_public_missions m
  where m.status in ('published','completed','expired')
     or m.seller_id=auth.uid()
  order by case when m.status='published' then 0 else 1 end,m.created_at desc
  limit greatest(1,least(coalesce(p_limit,60),100));
$function$;

revoke all on function public.influencer_public_mission_create(uuid,text,text,text,uuid,bigint,bigint,text[],timestamptz) from public,anon;
revoke all on function public.influencer_public_mission_edit(uuid,text,text,text,uuid,bigint,bigint,text[],timestamptz) from public,anon;
revoke all on function public.influencer_public_mission_publish(uuid) from public,anon;
revoke all on function public.influencer_public_mission_cancel(uuid) from public,anon;
revoke all on function public.influencer_public_mission_submit(uuid,text,text,timestamptz) from public,anon;
revoke all on function public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamptz,text) from public,anon,authenticated;
revoke all on function public.influencer_public_mission_review(uuid,boolean,bigint,boolean,boolean,timestamptz,text) from public,anon;
revoke all on function private.influencer_public_mission_resolve_winner(uuid) from public,anon,authenticated;
revoke all on function public.influencer_public_mission_expire(uuid) from public,anon;
revoke all on function public.influencer_public_mission_moderation_queue() from public,anon;
revoke all on function public.influencer_public_mission_audit_list(uuid) from public,anon;
revoke all on function public.influencer_public_mission_list(integer) from public,anon;

grant execute on function public.influencer_public_mission_create(uuid,text,text,text,uuid,bigint,bigint,text[],timestamptz) to authenticated;
grant execute on function public.influencer_public_mission_edit(uuid,text,text,text,uuid,bigint,bigint,text[],timestamptz) to authenticated;
grant execute on function public.influencer_public_mission_publish(uuid) to authenticated;
grant execute on function public.influencer_public_mission_cancel(uuid) to authenticated;
grant execute on function public.influencer_public_mission_submit(uuid,text,text,timestamptz) to authenticated;
grant execute on function public.influencer_public_mission_review(uuid,boolean,bigint,boolean,boolean,timestamptz,text) to authenticated;
grant execute on function public.influencer_public_mission_expire(uuid) to authenticated,service_role;
grant execute on function public.influencer_public_mission_moderation_queue() to authenticated;
grant execute on function public.influencer_public_mission_audit_list(uuid) to authenticated;
grant execute on function public.influencer_public_mission_list(integer) to anon,authenticated;
grant execute on function public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamptz,text) to service_role;
grant execute on function private.influencer_public_mission_resolve_winner(uuid) to service_role;

comment on table public.influencer_public_missions is
  'Single-winner public influencer missions. This product is separate from tiered influencer campaigns.';
comment on table public.influencer_public_mission_videos is
  'One row per submitted video. A creator may submit multiple videos for a mission.';
comment on function public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamptz,text) is
  'Server-only metrics ingestion; records the first observed threshold crossing. A moderator must approve before any payout.';
comment on function public.influencer_public_mission_review(uuid,boolean,bigint,boolean,boolean,timestamptz,text) is
  'Human moderator decision with mandatory written reason; only the earliest eligible verified crossing may be paid.';
comment on function public.influencer_public_mission_expire(uuid) is
  'Settles an expired public mission only when no threshold-qualified submission is awaiting human review. Seller receives 95%, VAlex retains 5%.';

notify pgrst, 'reload schema';
