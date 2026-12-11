
-- Tiered influencer campaigns: isolated from the legacy one-reward challenge tables.
create table if not exists public.influencer_ambassador_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  tiktok_handle text not null check (char_length(tiktok_handle) between 2 and 80),
  profile_url text not null check (profile_url ~* '^https://(www\.)?tiktok\.com/@[A-Za-z0-9._]+/?$'),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  review_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.influencer_campaigns (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  product_id uuid references public.products(id) on delete set null,
  title text not null check (char_length(title) between 3 and 120),
  brief text not null check (char_length(brief) between 20 and 4000),
  cover_media_key text,
  status text not null default 'draft' check (status in ('draft','open','closed','cancelled')),
  fee_bps integer not null default 1000 check (fee_bps = 1000),
  publish_fee_cents bigint not null default 25000 check (publish_fee_cents = 25000),
  min_days_public integer not null default 30 check (min_days_public between 30 and 60),
  deadline_at timestamptz not null,
  reserved_cents bigint not null default 0 check (reserved_cents >= 0),
  paid_cents bigint not null default 0 check (paid_cents >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.influencer_campaign_tiers (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.influencer_campaigns(id) on delete cascade,
  threshold_views bigint not null check (threshold_views in (1,1000,10000,100000,1000000)),
  reward_cents bigint not null check (reward_cents > 0),
  status text not null default 'open' check (status in ('open','won','paid','cancelled')),
  winner_participation_id uuid,
  winner_creator_id uuid references auth.users(id),
  claimed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique(campaign_id,threshold_views)
);

create table if not exists public.influencer_campaign_participations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.influencer_campaigns(id) on delete restrict,
  creator_id uuid not null references auth.users(id) on delete cascade,
  tiktok_handle text not null,
  video_url text,
  video_published_at timestamptz,
  evidence_media_key text,
  views_latest bigint not null default 0 check (views_latest >= 0),
  views_checked_at timestamptz,
  is_public_latest boolean,
  owner_matches_latest boolean,
  status text not null default 'accepted' check (status in ('accepted','submitted','rejected','disputed')),
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(campaign_id,creator_id)
);

alter table public.influencer_campaign_tiers
  drop constraint if exists influencer_campaign_tiers_winner_participation_id_fkey;
alter table public.influencer_campaign_tiers
  add constraint influencer_campaign_tiers_winner_participation_id_fkey
  foreign key (winner_participation_id) references public.influencer_campaign_participations(id) on delete restrict;

create table if not exists public.influencer_campaign_audit (
  id bigint generated always as identity primary key,
  campaign_id uuid references public.influencer_campaigns(id) on delete set null,
  tier_id uuid references public.influencer_campaign_tiers(id) on delete set null,
  participation_id uuid references public.influencer_campaign_participations(id) on delete set null,
  actor uuid references auth.users(id),
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists influencer_campaigns_public_idx
  on public.influencer_campaigns(status,deadline_at,created_at desc);
create index if not exists influencer_campaigns_seller_idx
  on public.influencer_campaigns(seller_id,created_at desc);
create index if not exists influencer_campaign_participations_creator_idx
  on public.influencer_campaign_participations(creator_id,created_at desc);
create index if not exists influencer_campaign_tiers_winner_idx
  on public.influencer_campaign_tiers(winner_creator_id,status);

alter table public.influencer_ambassador_applications enable row level security;
alter table public.influencer_campaigns enable row level security;
alter table public.influencer_campaign_tiers enable row level security;
alter table public.influencer_campaign_participations enable row level security;
alter table public.influencer_campaign_audit enable row level security;

drop policy if exists influencer_ambassador_applications_read on public.influencer_ambassador_applications;
create policy influencer_ambassador_applications_read on public.influencer_ambassador_applications
for select to authenticated using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists influencer_campaigns_read on public.influencer_campaigns;
create policy influencer_campaigns_read on public.influencer_campaigns
for select to authenticated using (status = 'open' or seller_id = (select auth.uid()) or public.is_admin());

drop policy if exists influencer_campaign_tiers_read on public.influencer_campaign_tiers;
create policy influencer_campaign_tiers_read on public.influencer_campaign_tiers
for select to authenticated using (
  exists (select 1 from public.influencer_campaigns c
    where c.id = campaign_id and (c.status = 'open' or c.seller_id = (select auth.uid()) or public.is_admin()))
);

drop policy if exists influencer_campaign_participations_read on public.influencer_campaign_participations;
create policy influencer_campaign_participations_read on public.influencer_campaign_participations
for select to authenticated using (
  creator_id = (select auth.uid())
  or public.is_admin()
  or exists (select 1 from public.influencer_campaigns c
    where c.id = campaign_id and c.seller_id = (select auth.uid()))
);

drop policy if exists influencer_campaign_audit_read on public.influencer_campaign_audit;
create policy influencer_campaign_audit_read on public.influencer_campaign_audit
for select to authenticated using (
  public.is_admin()
  or exists (select 1 from public.influencer_campaigns c
    where c.id = campaign_id and (c.seller_id = (select auth.uid())
      or exists(select 1 from public.influencer_campaign_participations p
        where p.id = participation_id and p.creator_id = (select auth.uid()))))
);

grant select on public.influencer_ambassador_applications,
  public.influencer_campaigns, public.influencer_campaign_tiers,
  public.influencer_campaign_participations, public.influencer_campaign_audit
to authenticated;
revoke insert, update, delete on public.influencer_ambassador_applications,
  public.influencer_campaigns, public.influencer_campaign_tiers,
  public.influencer_campaign_participations, public.influencer_campaign_audit
from anon, authenticated;

create or replace function public.influencer_ambassador_apply(p_tiktok_handle text, p_profile_url text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_handle text;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  v_handle := trim(p_tiktok_handle);
  if char_length(v_handle) < 2 or char_length(v_handle) > 80 then raise exception 'Identifiant TikTok invalide.'; end if;
  if p_profile_url !~* '^https://(www\.)?tiktok\.com/@[A-Za-z0-9._]+/?$' then raise exception 'Lien de profil TikTok invalide.'; end if;
  insert into public.influencer_ambassador_applications(user_id,tiktok_handle,profile_url,status,review_note,reviewed_by,reviewed_at,updated_at)
  values(auth.uid(),v_handle,p_profile_url,'pending',null,null,null,now())
  on conflict(user_id) do update set tiktok_handle=excluded.tiktok_handle,profile_url=excluded.profile_url,
    status=case when influencer_ambassador_applications.status='approved' then 'approved' else 'pending' end,
    review_note=null,reviewed_by=null,reviewed_at=null,updated_at=now()
  returning id into v_id;
  insert into public.influencer_campaign_audit(actor,action,detail)
  values(auth.uid(),'ambassador_applied',jsonb_build_object('application_id',v_id,'tiktok_handle',v_handle));
  return v_id;
end $$;

create or replace function public.influencer_ambassador_review(p_application uuid,p_approved boolean,p_note text default null)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.influencer_ambassador_applications;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  select * into a from public.influencer_ambassador_applications where id=p_application for update;
  if not found then raise exception 'Candidature introuvable.'; end if;
  update public.influencer_ambassador_applications set status=case when p_approved then 'approved' else 'rejected' end,
    review_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now()
  where id=p_application;
  insert into public.influencer_campaign_audit(actor,action,detail)
  values(auth.uid(),'ambassador_reviewed',jsonb_build_object('application_id',p_application,'approved',p_approved,'note',p_note));
  return case when p_approved then 'approved' else 'rejected' end;
end $$;

create or replace function public.influencer_campaign_create(
  p_shop uuid,p_title text,p_brief text,p_deadline timestamptz,p_product uuid,
  p_cover_media_key text,p_tiers jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_count int; v_sum int; t jsonb; v_threshold bigint; v_reward bigint;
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
  if p_deadline < now()+interval '2 days' then raise exception 'La date limite doit être dans au moins 2 jours.'; end if;
  if p_tiers is null or jsonb_typeof(p_tiers)<>'array' then raise exception 'Sélectionnez au moins un palier.'; end if;
  v_count:=jsonb_array_length(p_tiers);
  if v_count<1 or v_count>5 then raise exception 'Le nombre de paliers est invalide.'; end if;
  if p_cover_media_key is not null and p_cover_media_key !~ ('^'||auth.uid()::text||'/challenges/[A-Za-z0-9._-]+$') then
    raise exception 'Fichier de couverture non autorisé.';
  end if;
  insert into public.influencer_campaigns(shop_id,seller_id,product_id,title,brief,cover_media_key,deadline_at)
  values(p_shop,auth.uid(),p_product,trim(p_title),trim(p_brief),p_cover_media_key,p_deadline)
  returning id into v_id;
  for t in select value from jsonb_array_elements(p_tiers) loop
    v_threshold:=(t->>'threshold_views')::bigint;
    v_reward:=round((t->>'reward_gourdes')::numeric*100)::bigint;
    if v_threshold not in (1,1000,10000,100000,1000000) or v_reward<=0 then raise exception 'Palier ou récompense invalide.'; end if;
    insert into public.influencer_campaign_tiers(campaign_id,threshold_views,reward_cents)
    values(v_id,v_threshold,v_reward);
  end loop;
  if (select count(*) from public.influencer_campaign_tiers where campaign_id=v_id)<>v_count then
    raise exception 'Paliers en double.';
  end if;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(v_id,auth.uid(),'campaign_created',jsonb_build_object('tiers',p_tiers));
  return v_id;
end $$;

create or replace function public.influencer_campaign_publish(p_campaign uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.influencer_campaigns; v_reward bigint; v_fee bigint; v_total bigint;
  v_seller_acct uuid; v_revenue uuid;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or c.seller_id<>auth.uid() then raise exception 'Campagne introuvable.'; end if;
  if c.status<>'draft' then raise exception 'Cette campagne n’est plus un brouillon.'; end if;
  if c.deadline_at<now()+interval '1 day' then raise exception 'La date limite est trop proche.'; end if;
  if not exists(select 1 from public.shops s where s.id=c.shop_id and s.owner_id=auth.uid()
    and s.status='approved' and s.is_active and not s.is_demo) then raise exception 'Boutique non éligible.'; end if;
  select coalesce(sum(reward_cents),0) into v_reward from public.influencer_campaign_tiers where campaign_id=c.id;
  if v_reward<=0 then raise exception 'Aucun palier rémunéré.'; end if;
  select coalesce(sum(ceil(reward_cents*1000/10000.0)),0) into v_fee
    from public.influencer_campaign_tiers where campaign_id=c.id;
  v_total:=v_reward+v_fee+c.publish_fee_cents;
  perform public.wallet_move(c.seller_id,v_total,'available','blocked','influencer-campaign:reserve:'||c.id,null,'Défi influenceur : budget et frais réservés');
  v_seller_acct:=public.wallet_account_for(c.seller_id);
  v_revenue:=public.platform_account('valex_revenue');
  perform public.ledger_post('influencer-campaign:publish-fee:'||c.id,'fee',c.publish_fee_cents,
    jsonb_build_array(
      jsonb_build_object('account_id',v_seller_acct,'bucket','blocked','amount_cents',-c.publish_fee_cents),
      jsonb_build_object('account_id',v_revenue,'bucket','available','amount_cents',c.publish_fee_cents)
    ),null,null,'Frais fixes de publication du défi influenceur',auth.uid());
  update public.influencer_campaigns set status='open',reserved_cents=v_total,paid_cents=c.publish_fee_cents,published_at=now(),updated_at=now()
  where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_published',jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total));
  return jsonb_build_object('rewards_cents',v_reward,'commission_cents',v_fee,'publish_fee_cents',c.publish_fee_cents,'reserved_cents',v_total);
end $$;

create or replace function public.influencer_campaign_apply(p_campaign uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.influencer_campaigns; a public.influencer_ambassador_applications; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or c.status<>'open' or c.deadline_at<now() then raise exception 'Cette campagne n’est plus ouverte.'; end if;
  if c.seller_id=auth.uid() then raise exception 'Vous ne pouvez pas participer à votre propre campagne.'; end if;
  select * into a from public.influencer_ambassador_applications where user_id=auth.uid() and status='approved';
  if not found then raise exception 'Votre compte ambassadeur doit être approuvé.'; end if;
  insert into public.influencer_campaign_participations(campaign_id,creator_id,tiktok_handle)
  values(c.id,auth.uid(),a.tiktok_handle) returning id into v_id;
  insert into public.influencer_campaign_audit(campaign_id,participation_id,actor,action)
  values(c.id,v_id,auth.uid(),'creator_joined');
  return v_id;
exception when unique_violation then raise exception 'Vous participez déjà à cette campagne.';
end $$;

create or replace function public.influencer_campaign_submit(
  p_participation uuid,p_video_url text,p_video_published_at timestamptz,p_paid_partnership boolean,p_evidence_media_key text default null
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.influencer_campaign_participations; c public.influencer_campaigns;
begin
  select * into p from public.influencer_campaign_participations where id=p_participation for update;
  if not found or p.creator_id<>auth.uid() then raise exception 'Participation introuvable.'; end if;
  select * into c from public.influencer_campaigns where id=p.campaign_id;
  if p.status not in ('accepted','submitted') then raise exception 'Cette participation ne peut plus être modifiée.'; end if;
  if not p_paid_partnership then raise exception 'Activez la déclaration de partenariat rémunéré sur TikTok.'; end if;
  if p_video_url !~* '^https://([a-z0-9-]+\.)?tiktok\.com/' then raise exception 'Lien TikTok invalide.'; end if;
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
  select * into p from public.influencer_campaign_participations where id=p_participation for update;
  if not found or p.status not in ('submitted','disputed') then raise exception 'Soumission introuvable ou non vérifiable.'; end if;
  select * into c from public.influencer_campaigns where id=p.campaign_id for update;
  select * into t from public.influencer_campaign_tiers where campaign_id=c.id and threshold_views=p_threshold_views for update;
  if not found then raise exception 'Palier introuvable.'; end if;
  update public.influencer_campaign_participations set views_latest=greatest(p_views,0),views_checked_at=now(),
    is_public_latest=p_is_public,owner_matches_latest=p_owner_matches,review_note=nullif(trim(p_note),''),status=
      case when not p_is_public or not p_owner_matches then 'disputed' else 'submitted' end,updated_at=now()
  where id=p.id;
  if not p_is_public or not p_owner_matches then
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

create or replace function public.influencer_campaign_admin_pay_tier(p_tier uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.influencer_campaign_tiers; c public.influencer_campaigns; p public.influencer_campaign_participations;
  v_fee bigint; v_total bigint; v_seller_acct uuid; v_creator_acct uuid; v_revenue uuid;
begin
  if not public.is_admin() then raise exception 'Réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
  select * into t from public.influencer_campaign_tiers where id=p_tier for update;
  if not found then raise exception 'Palier introuvable.'; end if;
  if t.status='paid' then return jsonb_build_object('status','already_paid'); end if;
  if t.status<>'won' then raise exception 'Aucun gagnant vérifié pour ce palier.'; end if;
  select * into c from public.influencer_campaigns where id=t.campaign_id for update;
  select * into p from public.influencer_campaign_participations where id=t.winner_participation_id for update;
  if p.is_public_latest is distinct from true or p.owner_matches_latest is distinct from true or p.views_latest<t.threshold_views then
    raise exception 'La vidéo ne satisfait plus les contrôles de visibilité, de propriété ou de vues.';
  end if;
  if p.video_published_at + make_interval(days=>c.min_days_public)>now() then
    raise exception 'La période de maintien public de % jours n’est pas terminée.',c.min_days_public;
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
  values(c.id,t.id,p.id,auth.uid(),'tier_paid',jsonb_build_object('reward_cents',t.reward_cents,'fee_cents',v_fee,'views',p.views_latest));
  return jsonb_build_object('status','paid','reward_cents',t.reward_cents,'fee_cents',v_fee);
end $$;

create or replace function public.influencer_campaign_close(p_campaign uuid)
returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.influencer_campaigns; v_pending int; v_release bigint;
begin
  select * into c from public.influencer_campaigns where id=p_campaign for update;
  if not found or (c.seller_id<>auth.uid() and not public.is_admin()) then raise exception 'Campagne introuvable.'; end if;
  if c.status<>'open' then raise exception 'Cette campagne n’est pas ouverte.'; end if;
  select count(*) into v_pending from public.influencer_campaign_tiers where campaign_id=c.id and status='won';
  if v_pending>0 then raise exception 'Des paliers ont un gagnant en attente de paiement.'; end if;
  v_release:=greatest(c.reserved_cents-c.paid_cents,0);
  if v_release>0 then
    perform public.wallet_move(c.seller_id,v_release,'blocked','available','influencer-campaign:release:'||c.id,null,'Défi influenceur : budget non utilisé libéré');
  end if;
  update public.influencer_campaign_tiers set status='cancelled' where campaign_id=c.id and status='open';
  update public.influencer_campaigns set status='closed',updated_at=now() where id=c.id;
  insert into public.influencer_campaign_audit(campaign_id,actor,action,detail)
  values(c.id,auth.uid(),'campaign_closed',jsonb_build_object('released_cents',v_release));
  return v_release;
end $$;

revoke all on function public.influencer_ambassador_apply(text,text) from public,anon;
revoke all on function public.influencer_ambassador_review(uuid,boolean,text) from public,anon;
revoke all on function public.influencer_campaign_create(uuid,text,text,timestamptz,uuid,text,jsonb) from public,anon;
revoke all on function public.influencer_campaign_publish(uuid) from public,anon;
revoke all on function public.influencer_campaign_apply(uuid) from public,anon;
revoke all on function public.influencer_campaign_submit(uuid,text,timestamptz,boolean,text) from public,anon;
revoke all on function public.influencer_campaign_admin_record_views(uuid,bigint,bigint,boolean,boolean,text) from public,anon;
revoke all on function public.influencer_campaign_admin_pay_tier(uuid) from public,anon;
revoke all on function public.influencer_campaign_close(uuid) from public,anon;
grant execute on function public.influencer_ambassador_apply(text,text) to authenticated;
grant execute on function public.influencer_ambassador_review(uuid,boolean,text) to authenticated;
grant execute on function public.influencer_campaign_create(uuid,text,text,timestamptz,uuid,text,jsonb) to authenticated;
grant execute on function public.influencer_campaign_publish(uuid) to authenticated;
grant execute on function public.influencer_campaign_apply(uuid) to authenticated;
grant execute on function public.influencer_campaign_submit(uuid,text,timestamptz,boolean,text) to authenticated;
grant execute on function public.influencer_campaign_admin_record_views(uuid,bigint,bigint,boolean,boolean,text) to authenticated;
grant execute on function public.influencer_campaign_admin_pay_tier(uuid) to authenticated;
grant execute on function public.influencer_campaign_close(uuid) to authenticated;
