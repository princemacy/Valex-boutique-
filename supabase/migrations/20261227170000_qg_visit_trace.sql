-- Suivi détaillé VAlex : appareil, réseau, robots et parcours. Lecture réservée au QG (is_admin = MFA AAL2).
create table if not exists private.visit_trace (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitor_id text, user_id uuid, consent boolean not null default false,
  route text, item text, search text,
  ip inet, country text, region text, city text,
  device_brand text, device_model text, os text, browser text,
  actor text not null default 'human' check (actor in ('human','search_bot','ai','preview','bot','suspect')),
  actor_name text, source text, campaign text,
  event text not null default 'page' check (event in ('page','leave','click','dead','rage','error','api_error','notfound')),
  detail text, duration_ms int, scroll int, screen text, lang text, net text, mode text, is_returning boolean
);
create index if not exists visit_trace_time on private.visit_trace(created_at desc);
create index if not exists visit_trace_visitor on private.visit_trace(visitor_id, created_at);
revoke all on private.visit_trace from public, anon, authenticated;

-- Seul le serveur Cloudflare connaît le jeton ; la base n'en garde que l'empreinte
-- (private.secrets, nom TRACK_SECRET_SHA256).
create or replace function public.record_trace(p_token text, p jsonb)
returns void language plpgsql security definer
set search_path = 'pg_catalog','public','private','extensions','pg_temp' as $$
declare
  v_ok boolean; v_consent boolean := coalesce((p->>'consent')::boolean,false);
  v_actor text := coalesce(p->>'actor','human'); v_ip inet; v_full boolean;
  v_event text := coalesce(p->>'event','page'); v_tech boolean;
begin
  select exists(select 1 from private.secrets s where s.name='TRACK_SECRET_SHA256'
    and s.value = encode(digest(coalesce(p_token,''),'sha256'),'hex')) into v_ok;
  if not v_ok then raise exception 'Refusé.' using errcode='42501'; end if;
  begin v_ip := (p->>'ip')::inet; exception when others then v_ip := null; end;
  -- Garde-fou : 600 traces par IP et par 10 minutes.
  if v_ip is not null and (select count(*) from private.visit_trace
      where ip = v_ip and created_at > now() - interval '10 minutes') >= 1200 then return; end if;
  -- Sans accord : seulement le minimum de sécurité. Les robots ne sont pas des personnes.
  v_full := v_consent or v_actor <> 'human';
  -- Les pannes restent utiles sans identité : page et message technique seulement.
  v_tech := v_full or v_event in ('error','api_error','notfound');
  insert into private.visit_trace(visitor_id,user_id,consent,route,item,search,ip,country,region,city,
    device_brand,device_model,os,browser,actor,actor_name,source,campaign,
    event,detail,duration_ms,scroll,screen,lang,net,mode,is_returning)
  values (
    case when v_full then left(p->>'visitor',64) end,
    case when v_consent then auth.uid() end, v_consent,
    case when v_tech then left(p->>'route',60) end,
    case when v_full then left(p->>'item',80) end,
    case when v_full then left(p->>'search',80) end,
    v_ip, left(p->>'country',2),
    case when v_full then left(p->>'region',80) end,
    case when v_full then left(p->>'city',80) end,
    case when v_full then left(p->>'brand',40) end,
    case when v_full then left(p->>'model',60) end,
    case when v_full then left(p->>'os',40) end,
    case when v_full then left(p->>'browser',40) end,
    v_actor, left(p->>'actor_name',60),
    case when v_full then left(p->>'source',100) end,
    case when v_full then left(p->>'campaign',120) end,
    v_event, case when v_tech then left(p->>'detail',120) end,
    case when v_full and p->>'duration_ms' is not null then least((p->>'duration_ms')::int,1800000) end,
    case when v_full and p->>'scroll' is not null then least((p->>'scroll')::int,100) end,
    case when v_full then left(p->>'screen',12) end, case when v_full then left(p->>'lang',12) end,
    case when v_full then left(p->>'net',8) end, case when v_full then left(p->>'mode',12) end,
    case when v_full then (p->>'returning')::boolean end);
end $$;
revoke all on function public.record_trace(text,jsonb) from public;
grant execute on function public.record_trace(text,jsonb) to anon, authenticated;

create or replace function public.admin_qg_trace(p_since timestamptz, p_until timestamptz)
returns jsonb language plpgsql stable security definer
set search_path = 'pg_catalog','public','private','pg_temp' as $$
declare r jsonb;
begin
  if public.is_admin() is not true then raise exception 'Accès réservé au QG.' using errcode='42501'; end if;
  if p_since is null or p_until is null or p_until <= p_since or p_until - p_since > interval '366 days' then
    raise exception 'Période invalide.' using errcode='22023'; end if;
  with t as (select * from private.visit_trace where created_at >= p_since and created_at < p_until),
  h as (select * from t where actor='human' and visitor_id is not null),
  s as (
    select visitor_id, min(created_at) first_seen, max(created_at) last_seen,
      count(*) filter (where event='page') pages,
      coalesce(sum(duration_ms),0)/1000 seconds,
      count(*) filter (where event='click') clicks,
      count(*) filter (where event in ('dead','rage','error','api_error','notfound')) problems,
      (array_agg(user_id) filter (where user_id is not null))[1] user_id,
      max(city) city, max(region) region, max(country) country, max(device_brand) brand, max(device_model) model,
      max(os) os, max(browser) browser, max(screen) screen, max(lang) lang, max(net) net, max(mode) mode,
      bool_or(is_returning) as "returning",
      (array_agg(source order by created_at) filter (where source is not null))[1] source,
      max(campaign) campaign,
      (array_agg(route order by created_at) filter (where event='page'))[1] landing,
      (array_agg(route order by created_at desc) filter (where event='page'))[1] exit,
      max(search) search,
      coalesce(array_agg(distinct route) filter (where route is not null),'{}') routes,
      case when bool_or(route='order_done') then 5 when bool_or(route in ('checkout','payment')) then 4
           when bool_or(route='cart') then 3 when bool_or(route='product') then 2 else 1 end step
    from h group by visitor_id),
  pg as (
    select route name, count(*) filter (where event='page') views,
      coalesce(round(avg(duration_ms) filter (where event='leave')/1000),0) seconds,
      coalesce(round(avg(scroll) filter (where event='leave')),0) scroll,
      count(*) filter (where event in ('dead','rage','error','api_error','notfound')) problems
    from t where actor='human' and route is not null group by route)
  select jsonb_build_object(
    'online', (select count(distinct visitor_id) from private.visit_trace
               where actor='human' and created_at > now() - interval '5 minutes'),
    'visitors', (select count(*) from s),
    'no_consent_hits', (select count(*) from t where actor='human' and not consent and event='page'),
    'funnel', (select jsonb_build_object('visit',count(*),'product',count(*) filter(where step>=2),
      'cart',count(*) filter(where step>=3),'payment',count(*) filter(where step>=4),
      'order',count(*) filter(where step>=5)) from s),
    'sources', coalesce((select jsonb_agg(x) from (select coalesce(source,'direct') name, count(*) n, count(*) filter (where step=5) orders from s group by 1 order by 2 desc limit 12) x),'[]'),
    'pages', coalesce((select jsonb_agg(x) from (select pg.*, (select count(*) from s where s.exit=pg.name) exits from pg order by views desc limit 30) x),'[]'),
    'problems', coalesce((select jsonb_agg(x) from (select event, coalesce(route,'?') route, coalesce(detail,'') detail, count(*) n,
      count(distinct visitor_id) people, max(created_at) last_seen from t
      where event in ('dead','rage','error','api_error','notfound') and actor in ('human','suspect') group by 1,2,3 order by 4 desc limit 40) x),'[]'),
    'bots', coalesce((select jsonb_agg(x) from (select actor, coalesce(actor_name,'Inconnu') name, count(*) n,
      max(created_at) last_seen from t where actor<>'human' group by 1,2 order by 3 desc limit 30) x),'[]'),
    'people', coalesce((select jsonb_agg(x) from (select s.*, coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),p.username,'Anonyme') name
      from s left join public.profiles p on p.id=s.user_id order by s.last_seen desc limit 100) x),'[]')
  ) into r;
  return r;
end $$;

create or replace function public.admin_qg_trace_person(p_visitor text)
returns jsonb language plpgsql stable security definer
set search_path = 'pg_catalog','public','private','pg_temp' as $$
begin
  if public.is_admin() is not true then raise exception 'Accès réservé au QG.' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at) from (
    select created_at,event,detail,duration_ms,scroll,route,item,search,host(ip) ip,country,region,city,device_brand,device_model,os,browser,source,campaign
    from private.visit_trace where visitor_id = p_visitor order by created_at desc limit 500) x),'[]');
end $$;
revoke all on function public.admin_qg_trace(timestamptz,timestamptz), public.admin_qg_trace_person(text) from public, anon;
grant execute on function public.admin_qg_trace(timestamptz,timestamptz), public.admin_qg_trace_person(text) to authenticated;

-- 30 jours : l'adresse IP est effacée. 180 jours : la trace est supprimée.
select cron.schedule('valex-trace-purge','17 3 * * *', $$
  update private.visit_trace set ip = null where ip is not null and created_at < now() - interval '30 days';
  delete from private.visit_trace where created_at < now() - interval '180 days';
$$);
