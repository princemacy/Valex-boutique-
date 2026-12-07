create table if not exists public.tiktok_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  open_id text not null unique,
  display_name text,
  connected_at timestamptz not null default now()
);

create table if not exists public.tiktok_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  access_token_enc text not null,
  refresh_token_enc text,
  expires_at timestamptz,
  scopes text,
  updated_at timestamptz not null default now()
);

create table if not exists public.influencer_challenges (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references auth.users(id),
  title text not null check (char_length(title) between 5 and 120),
  brief text not null check (char_length(brief) between 20 and 4000),
  product_id uuid,
  reward_cents bigint not null check (reward_cents >= 50000),
  max_creators int not null default 1 check (max_creators between 1 and 20),
  min_views int not null default 1000 check (min_views >= 0),
  target_views int not null default 5000 check (target_views >= min_views),
  min_days_public int not null default 7 check (min_days_public between 1 and 60),
  deadline_at timestamptz not null,
  fee_bps int not null default 1000 check (fee_bps between 0 and 3000),
  reserved_cents bigint not null default 0 check (reserved_cents >= 0),
  paid_cents bigint not null default 0 check (paid_cents >= 0),
  status text not null default 'draft' check (status in ('draft','open','closed','cancelled')),
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists influencer_challenges_open_idx on public.influencer_challenges (status, deadline_at);

create table if not exists public.challenge_participations (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.influencer_challenges(id) on delete restrict,
  creator_id uuid not null references auth.users(id),
  status text not null default 'accepted'
    check (status in ('accepted','submitted','verified','rejected','paid','expired','disputed')),
  reserved_cents bigint not null default 0,
  tiktok_video_id text,
  video_url text,
  paid_partnership_confirmed boolean not null default false,
  video_published_at timestamptz,
  views_latest bigint not null default 0,
  views_checked_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (challenge_id, creator_id)
);
create unique index if not exists challenge_video_unique on public.challenge_participations (tiktok_video_id) where tiktok_video_id is not null;

create table if not exists public.challenge_view_snapshots (
  id bigserial primary key,
  participation_id uuid not null references public.challenge_participations(id) on delete cascade,
  views bigint not null,
  is_public boolean not null default true,
  observed_at timestamptz not null default now()
);

create table if not exists public.challenge_audit (
  id bigserial primary key,
  challenge_id uuid,
  participation_id uuid,
  actor uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.tiktok_accounts enable row level security;
alter table public.tiktok_tokens enable row level security;
alter table public.influencer_challenges enable row level security;
alter table public.challenge_participations enable row level security;
alter table public.challenge_view_snapshots enable row level security;
alter table public.challenge_audit enable row level security;

revoke all on public.tiktok_tokens, public.challenge_audit, public.challenge_view_snapshots from anon, authenticated;
revoke insert, update, delete on public.influencer_challenges, public.challenge_participations, public.tiktok_accounts from anon, authenticated;
grant select on public.influencer_challenges, public.challenge_participations, public.tiktok_accounts to authenticated;

create policy challenges_read on public.influencer_challenges for select to authenticated
  using (status = 'open' or seller_id = auth.uid());
create policy participations_read on public.challenge_participations for select to authenticated
  using (creator_id = auth.uid() or exists (select 1 from public.influencer_challenges c where c.id = challenge_id and c.seller_id = auth.uid()));
create policy tiktok_account_read on public.tiktok_accounts for select to authenticated using (user_id = auth.uid());

create or replace function public.challenge_create(
  p_shop uuid, p_title text, p_brief text, p_reward_cents bigint, p_max_creators int,
  p_min_views int, p_target_views int, p_deadline timestamptz, p_product uuid default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if not exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) then
    raise exception 'Cette boutique ne vous appartient pas.';
  end if;
  if p_deadline < now() + interval '3 days' then raise exception 'La date limite doit être dans au moins 3 jours.'; end if;
  insert into public.influencer_challenges (shop_id, seller_id, title, brief, product_id, reward_cents, max_creators, min_views, target_views, deadline_at)
  values (p_shop, auth.uid(), p_title, p_brief, p_product, p_reward_cents, p_max_creators, p_min_views, p_target_views, p_deadline)
  returning id into v_id;
  insert into public.challenge_audit (challenge_id, actor, action) values (v_id, auth.uid(), 'created');
  return v_id;
end $$;

create or replace function public.challenge_publish(p_challenge uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.influencer_challenges; v_fee bigint; v_total bigint;
begin
  select * into c from public.influencer_challenges where id = p_challenge for update;
  if not found or c.seller_id <> auth.uid() then raise exception 'Défi introuvable.'; end if;
  if c.status <> 'draft' then raise exception 'Ce défi est déjà publié ou clos.'; end if;
  if c.deadline_at < now() + interval '1 day' then raise exception 'La date limite est trop proche.'; end if;
  v_fee := (c.reward_cents * c.fee_bps) / 10000;
  v_total := (c.reward_cents + v_fee) * c.max_creators;
  perform public.wallet_move(c.seller_id, v_total, 'available', 'blocked', 'challenge:reserve:' || c.id, null, 'Défi influenceur : budget réservé');
  update public.influencer_challenges set status = 'open', reserved_cents = v_total, published_at = now() where id = c.id;
  insert into public.challenge_audit (challenge_id, actor, action, detail) values (c.id, auth.uid(), 'published', jsonb_build_object('reserved_cents', v_total, 'fee_cents_per_creator', v_fee));
  return jsonb_build_object('reserved_cents', v_total, 'fee_cents_per_creator', v_fee);
end $$;

create or replace function public.challenge_apply(p_challenge uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.influencer_challenges; v_n int; v_id uuid; v_per bigint;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if not exists (select 1 from public.tiktok_accounts where user_id = auth.uid()) then
    raise exception 'Connectez d''abord votre compte TikTok.';
  end if;
  select * into c from public.influencer_challenges where id = p_challenge for update;
  if not found or c.status <> 'open' or c.deadline_at < now() then raise exception 'Ce défi n''est plus ouvert.'; end if;
  if c.seller_id = auth.uid() then raise exception 'Vous ne pouvez pas participer à votre propre défi.'; end if;
  select count(*) into v_n from public.challenge_participations where challenge_id = c.id and status not in ('rejected','expired');
  if v_n >= c.max_creators then raise exception 'Toutes les places sont prises.'; end if;
  v_per := c.reward_cents + (c.reward_cents * c.fee_bps) / 10000;
  insert into public.challenge_participations (challenge_id, creator_id, reserved_cents) values (c.id, auth.uid(), v_per)
  returning id into v_id;
  insert into public.challenge_audit (challenge_id, participation_id, actor, action) values (c.id, v_id, auth.uid(), 'applied');
  return v_id;
end $$;

create or replace function public.challenge_submit(p_participation uuid, p_video_url text, p_paid_partnership boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.challenge_participations; v_id text;
begin
  select * into p from public.challenge_participations where id = p_participation for update;
  if not found or p.creator_id <> auth.uid() then raise exception 'Participation introuvable.'; end if;
  if p.status not in ('accepted','submitted') then raise exception 'Cette participation ne peut plus être modifiée.'; end if;
  if not p_paid_partnership then raise exception 'Vous devez activer la déclaration de partenariat rémunéré sur TikTok.'; end if;
  v_id := substring(p_video_url from '/video/([0-9]{10,25})');
  if v_id is null or p_video_url !~* '^https://([a-z0-9-]+\.)?tiktok\.com/' then raise exception 'Lien TikTok invalide.'; end if;
  update public.challenge_participations set status = 'submitted', tiktok_video_id = v_id, video_url = p_video_url, paid_partnership_confirmed = true where id = p.id;
  insert into public.challenge_audit (challenge_id, participation_id, actor, action, detail) values (p.challenge_id, p.id, auth.uid(), 'submitted', jsonb_build_object('video_id', v_id));
end $$;

create or replace function public.challenge_record_views(p_participation uuid, p_views bigint, p_is_public boolean, p_published_at timestamptz, p_owner_matches boolean)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.challenge_participations; c public.influencer_challenges;
        v_reward bigint; v_fee bigint; v_creator_acct uuid; v_seller_acct uuid; v_rev uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Réservé au serveur.'; end if;
  select * into p from public.challenge_participations where id = p_participation for update;
  if not found then raise exception 'Participation introuvable.'; end if;
  select * into c from public.influencer_challenges where id = p.challenge_id for update;
  insert into public.challenge_view_snapshots (participation_id, views, is_public) values (p.id, p_views, p_is_public);
  update public.challenge_participations set views_latest = p_views, views_checked_at = now(), video_published_at = coalesce(p_published_at, video_published_at) where id = p.id;
  if p.status = 'paid' then return 'already_paid'; end if;
  if p.status not in ('submitted','verified') then return 'ignored'; end if;
  if not p_owner_matches then
    update public.challenge_participations set status = 'disputed', review_note = 'La vidéo n''appartient pas au compte TikTok connecté.' where id = p.id;
    return 'disputed';
  end if;
  if not p_is_public or p_views < c.target_views or (p_published_at is not null and p_published_at > c.deadline_at) then return 'waiting'; end if;
  if not exists (select 1 from public.challenge_view_snapshots s where s.participation_id = p.id and s.is_public and s.observed_at <= now() - make_interval(days => c.min_days_public)) then
    update public.challenge_participations set status = 'verified' where id = p.id;
    return 'verified_waiting_period';
  end if;
  v_reward := c.reward_cents;
  v_fee := (c.reward_cents * c.fee_bps) / 10000;
  v_seller_acct := public.wallet_account_for(c.seller_id);
  v_creator_acct := public.wallet_account_for(p.creator_id);
  v_rev := public.platform_account('valex_revenue');
  perform public.ledger_post(
    'challenge:pay:' || p.id, 'reward', v_reward + v_fee,
    jsonb_build_array(
      jsonb_build_object('account_id', v_seller_acct, 'bucket', 'blocked', 'amount_cents', -(v_reward + v_fee)),
      jsonb_build_object('account_id', v_creator_acct, 'bucket', 'available', 'amount_cents', v_reward),
      jsonb_build_object('account_id', v_rev, 'bucket', 'available', 'amount_cents', v_fee)
    ), null, null, 'Défi influenceur : récompense créateur', null);
  update public.challenge_participations set status = 'paid', paid_at = now() where id = p.id;
  update public.influencer_challenges set paid_cents = paid_cents + v_reward + v_fee where id = c.id;
  insert into public.challenge_audit (challenge_id, participation_id, action, detail) values (c.id, p.id, 'paid', jsonb_build_object('reward_cents', v_reward, 'fee_cents', v_fee, 'views', p_views));
  return 'paid';
end $$;

create or replace function public.challenge_close(p_challenge uuid)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.influencer_challenges; v_pending int; v_release bigint;
begin
  select * into c from public.influencer_challenges where id = p_challenge for update;
  if not found or (c.seller_id <> auth.uid() and coalesce(auth.role(), '') <> 'service_role') then raise exception 'Défi introuvable.'; end if;
  if c.status <> 'open' then raise exception 'Ce défi n''est pas ouvert.'; end if;
  update public.challenge_participations set status = 'expired'
   where challenge_id = c.id and status = 'accepted' and c.deadline_at < now();
  select count(*) into v_pending from public.challenge_participations where challenge_id = c.id and status in ('accepted','submitted','verified','disputed');
  if v_pending > 0 then raise exception 'Des participations sont encore en cours de vérification.'; end if;
  v_release := c.reserved_cents - c.paid_cents;
  if v_release > 0 then
    perform public.wallet_move(c.seller_id, v_release, 'blocked', 'available', 'challenge:release:' || c.id, null, 'Défi influenceur : budget non utilisé libéré');
  end if;
  update public.influencer_challenges set status = 'closed' where id = c.id;
  insert into public.challenge_audit (challenge_id, actor, action, detail) values (c.id, auth.uid(), 'closed', jsonb_build_object('released_cents', v_release));
  return v_release;
end $$;

revoke all on function public.challenge_record_views(uuid,bigint,boolean,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.challenge_record_views(uuid,bigint,boolean,timestamptz,boolean) to service_role;
revoke all on function public.challenge_create(uuid,text,text,bigint,int,int,int,timestamptz,uuid), public.challenge_publish(uuid), public.challenge_apply(uuid), public.challenge_submit(uuid,text,boolean), public.challenge_close(uuid) from public, anon;
grant execute on function public.challenge_create(uuid,text,text,bigint,int,int,int,timestamptz,uuid), public.challenge_publish(uuid),
  public.challenge_apply(uuid), public.challenge_submit(uuid,text,boolean), public.challenge_close(uuid) to authenticated;
