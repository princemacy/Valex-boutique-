-- Added product-level page journey, event item IDs and browser version details to the QG analytics RPCs.

CREATE OR REPLACE FUNCTION public.admin_qg_trace(p_since timestamp with time zone, p_until timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
declare r jsonb;
begin
  if public.is_admin() is not true or public.current_aal() is distinct from 'aal2' then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;
  if p_since is null or p_until is null or p_until<=p_since or p_until-p_since>interval '366 days' then
    raise exception 'Période invalide.' using errcode='22023';
  end if;

  with t as (
    select * from private.visit_trace where created_at>=p_since and created_at<p_until
  ),
  h as (
    select a.created_at,a.visitor_id,a.user_id,a.ref as route,a.meta
    from public.activity_log a
    where a.kind='visit' and a.created_at>=p_since and a.created_at<p_until
      and a.visitor_id is not null
  ),
  trace_rollup as (
    select visitor_id,
      coalesce(sum(duration_ms) filter(where event='leave'),0)::bigint as duration_ms,
      count(*) filter(where event='click')::integer as clicks,
      count(*) filter(where event in ('dead','rage','error','api_error','notfound'))::integer as problems,
      max(city) as network_city,max(region) as network_region,max(region_code) as region_code,
      max(postal_code) as postal_code,max(country) as network_country,max(timezone) as network_timezone,
      max(device_brand) as trace_brand,max(device_model) as trace_model,max(os) as trace_os,
      max(browser) as trace_browser,max(device_type) as trace_device_type,max(browser_version) as trace_browser_version,max(platform_version) as trace_platform_version
    from t
    where actor='human' and consent=true and visitor_id is not null
    group by visitor_id
  ),
  s0 as (
    select visitor_id,
      min(created_at) as first_seen,max(created_at) as last_seen,
      count(*)::integer as pages,count(*)::integer as visit_events,
      count(distinct route)::integer as distinct_pages,
      coalesce(array_agg(distinct route order by route) filter(where nullif(route,'') is not null),array[]::text[]) as routes,
      (array_agg(route order by created_at) filter(where nullif(route,'') is not null))[1] as landing,
      (array_agg(route order by created_at desc) filter(where nullif(route,'') is not null))[1] as exit,
      (array_agg(user_id order by created_at desc) filter(where user_id is not null))[1] as user_id,
      (array_agg(nullif(meta->>'source','') order by created_at desc) filter(where nullif(meta->>'source','') is not null))[1] as source,
      (array_agg(nullif(meta->>'referrer_host','') order by created_at desc) filter(where nullif(meta->>'referrer_host','') is not null))[1] as referrer_host,
      (array_agg(nullif(meta->>'utm_campaign','') order by created_at desc) filter(where nullif(meta->>'utm_campaign','') is not null))[1] as campaign,
      (array_agg(nullif(meta->>'utm_medium','') order by created_at desc) filter(where nullif(meta->>'utm_medium','') is not null))[1] as medium,
      (array_agg(nullif(meta->>'device_type','') order by created_at desc) filter(where nullif(meta->>'device_type','') is not null))[1] as device_type,
      (array_agg(nullif(meta->>'device_brand','') order by created_at desc) filter(where nullif(meta->>'device_brand','') is not null))[1] as brand,
      (array_agg(nullif(meta->>'device_model','') order by created_at desc) filter(where nullif(meta->>'device_model','') is not null))[1] as model,
      (array_agg(nullif(meta->>'os','') order by created_at desc) filter(where nullif(meta->>'os','') is not null))[1] as os,
      (array_agg(nullif(meta->>'browser','') order by created_at desc) filter(where nullif(meta->>'browser','') is not null))[1] as browser,
      (array_agg(nullif(meta->>'screen','') order by created_at desc) filter(where nullif(meta->>'screen','') is not null))[1] as screen,
      (array_agg(nullif(meta->>'lang','') order by created_at desc) filter(where nullif(meta->>'lang','') is not null))[1] as lang,
      (array_agg(nullif(meta->>'net','') order by created_at desc) filter(where nullif(meta->>'net','') is not null))[1] as net,
      (array_agg(nullif(meta->>'mode','') order by created_at desc) filter(where nullif(meta->>'mode','') is not null))[1] as mode,
      (array_agg(nullif(meta->>'timezone','') order by created_at desc) filter(where nullif(meta->>'timezone','') is not null))[1] as timezone,
      (array_agg(nullif(meta->>'browser_version','') order by created_at desc) filter(where nullif(meta->>'browser_version','') is not null))[1] as browser_version,
      (array_agg(nullif(meta->>'platform_version','') order by created_at desc) filter(where nullif(meta->>'platform_version','') is not null))[1] as platform_version,
      case when bool_or(route='order_done') then 5 when bool_or(route in ('checkout','payment')) then 4
           when bool_or(route='cart') then 3 when bool_or(route='product') then 2 else 1 end as step
    from h group by visitor_id
  ),
  s as (
    select s0.*,
      coalesce(tr.duration_ms,0)/1000.0 as seconds,
      coalesce(tr.clicks,0) as clicks,coalesce(tr.problems,0) as problems,
      tr.network_city,tr.network_region,tr.region_code,tr.postal_code,tr.network_country,tr.network_timezone,
      coalesce(s0.brand,tr.trace_brand) as brand,coalesce(s0.model,tr.trace_model) as model,
      coalesce(s0.os,tr.trace_os) as os,coalesce(s0.browser,tr.trace_browser) as browser,
      coalesce(s0.device_type,tr.trace_device_type) as device_type,
      coalesce(s0.browser_version,tr.trace_browser_version) as browser_version,
      coalesce(s0.platform_version,tr.trace_platform_version) as platform_version
    from s0 left join trace_rollup tr using(visitor_id)
  ),
  pg as (
    select h.route as name,
      count(*)::integer as views,
      coalesce(round((
        select avg(t2.duration_ms)/1000.0 from t t2
        where t2.actor='human' and t2.event='leave' and t2.route=h.route
      )),0) as seconds,
      coalesce(round((
        select avg(t3.scroll) from t t3
        where t3.actor='human' and t3.event='leave' and t3.route=h.route
      )),0) as scroll,
      (select count(*) from t t4 where t4.actor in ('human','suspect')
        and t4.event in ('dead','rage','error','api_error','notfound') and t4.route=h.route) as problems
    from h
    where h.route is not null
    group by h.route
  )
  select jsonb_build_object(
    'online',(select count(distinct visitor_id) from public.activity_log
      where kind='visit' and visitor_id is not null and created_at>now()-interval '5 minutes'),
    'visitors',(select count(*) from s),
    'no_consent_hits',(select count(*) from t where actor='human' and not consent and event='page'),
    'funnel',(select jsonb_build_object('visit',count(*),'product',count(*) filter(where step>=2),
      'cart',count(*) filter(where step>=3),'payment',count(*) filter(where step>=4),
      'order',count(*) filter(where step>=5)) from s),
    'sources',coalesce((select jsonb_agg(x) from (
      select coalesce(source,'direct') as name,count(*) as n,
        count(*) filter(where step=5) as orders
      from s group by 1 order by 2 desc limit 12
    ) x),'[]'::jsonb),
    'pages',coalesce((select jsonb_agg(x) from (
      select pg.*,(select count(*) from s where s.exit=pg.name) as exits
      from pg order by pg.views desc limit 30
    ) x),'[]'::jsonb),
    'problems',coalesce((select jsonb_agg(x) from (
      select event,coalesce(route,'?') as route,coalesce(detail,'') as detail,
        count(*) as n,count(distinct visitor_id) as people,max(created_at) as last_seen
      from t where event in ('dead','rage','error','api_error','notfound')
        and actor in ('human','suspect')
      group by event,route,detail order by count(*) desc limit 40
    ) x),'[]'::jsonb),
    'bots',coalesce((select jsonb_agg(x) from (
      select actor,coalesce(actor_name,'Inconnu') as name,count(*) as n,max(created_at) as last_seen
      from t where actor<>'human' group by actor,actor_name order by count(*) desc limit 30
    ) x),'[]'::jsonb),
    'people',coalesce((select jsonb_agg(x) from (
      select s.*,u.email,u.created_at as account_created_at,u.email_confirmed_at,
        p.username,p.first_name,p.last_name,p.city as profile_city,p.department as profile_department,
        coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),p.username,u.email,'Visiteur anonyme') as name,
        (s.user_id is not null) as has_account,
        case when s.user_id is not null then 'Compte connecté'
          else 'Visiteur anonyme / compte non vérifiable' end as account_status
      from s left join public.profiles p on p.id=s.user_id
      left join auth.users u on u.id=s.user_id
      order by s.last_seen desc limit 100
    ) x),'[]'::jsonb),
    'trace_health',jsonb_build_object(
      'last_human_event',(select max(created_at) from t where actor='human'),
      'last_robot_event',(select max(created_at) from t where actor<>'human'),
      'human_events',(select count(*) from t where actor='human'),
      'robot_events',(select count(*) from t where actor<>'human'),
      'activity_sessions',(select count(distinct visitor_id) from h),
      'activity_page_events',(select count(*) from h)
    )
  ) into r;

  return r;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_qg_trace_person(p_visitor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
declare
  v_user uuid;
begin
  if public.is_admin() is not true
     or public.current_aal() is distinct from 'aal2' then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;
  if p_visitor is null or p_visitor !~ '^s_[A-Za-z0-9-]{1,62}$' then
    raise exception 'Session invalide.' using errcode='22023';
  end if;

  select (array_agg(a.user_id order by a.created_at desc) filter(where a.user_id is not null))[1]
    into v_user
  from public.activity_log a
  where a.kind='visit' and a.visitor_id=p_visitor;

  return coalesce((
    with activity_events as (
      select
        a.created_at,
        'page'::text as event,
        a.ref as route,
        a.meta->>'item_id' as item,
        null::text as detail,
        null::integer as duration_ms,
        null::integer as scroll,
        a.meta->>'search' as search,
        a.meta->>'source' as source,
        a.meta->>'utm_campaign' as campaign,
        a.meta->>'device_brand' as device_brand,
        a.meta->>'device_model' as device_model,
        a.meta->>'os' as os,
        a.meta->>'browser' as browser,
        null::text as city,
        null::text as region,
        null::text as country,
        null::text as ip
      from public.activity_log a
      where a.kind='visit' and a.visitor_id=p_visitor
      order by a.created_at desc
      limit 500
    ),
    trace_events as (
      select
        t.created_at,t.event,t.route,t.item,t.detail,t.duration_ms,t.scroll,t.search,t.source,t.campaign,
        t.device_brand,t.device_model,t.os,t.browser,t.city,t.region,t.country,
        case
          when t.ip is null then null
          when family(t.ip)=4 then split_part(host(t.ip),'.',1)||'.'||split_part(host(t.ip),'.',2)||'.x.x'
          else left(host(t.ip),12)||'…'
        end as ip
      from private.visit_trace t
      where t.visitor_id=p_visitor
        and not (
          t.event='page' and exists (
            select 1 from public.activity_log a
            where a.kind='visit' and a.visitor_id=p_visitor and a.ref=t.route
              and abs(extract(epoch from (a.created_at-t.created_at))) < 10
          )
        )
      order by t.created_at desc
      limit 500
    ),
    all_events as (
      select * from activity_events
      union all
      select * from trace_events
    )
    select jsonb_agg(jsonb_build_object(
      'created_at',e.created_at,
      'event',e.event,
      'route',e.route,
      'item',e.item,
      'detail',e.detail,
      'duration_ms',e.duration_ms,
      'scroll',e.scroll,
      'search',e.search,
      'source',e.source,
      'campaign',e.campaign,
      'device_brand',e.device_brand,
      'device_model',e.device_model,
      'os',e.os,
      'browser',e.browser,
      'city',e.city,
      'region',e.region,
      'country',e.country,
      'ip',e.ip,
      'user_id',v_user,
      'email',u.email,
      'username',p.username,
      'account_status',case when v_user is null then 'Visiteur anonyme / compte non vérifiable' else 'Compte connecté' end
    ) order by e.created_at)
    from all_events e
    left join auth.users u on u.id=v_user
    left join public.profiles p on p.id=v_user
  ),'[]'::jsonb);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_qg_visitor_details(p_since timestamp with time zone, p_until timestamp with time zone, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit,100),1),200);
  v_result jsonb;
begin
  if public.is_admin() is not true
     or public.current_aal() is distinct from 'aal2' then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;
  if p_since is null or p_until is null or p_until<=p_since
     or p_until-p_since>interval '366 days' then
    raise exception 'Période de statistiques invalide.' using errcode='22023';
  end if;

  with scoped as (
    select a.id,a.created_at,a.ref,a.visitor_id,a.user_id,a.meta,
      coalesce(nullif(a.visitor_id,''),case when a.user_id is not null then 'u_'||a.user_id::text else 'event_'||a.id::text end) as session_key
    from public.activity_log a
    where a.kind='visit' and a.created_at>=p_since and a.created_at<p_until
  ),
  trace_rollup as (
    select visitor_id,
      max(city) as network_city,max(region) as network_region,max(region_code) as region_code,
      max(postal_code) as postal_code,max(country) as network_country,max(timezone) as network_timezone,
      max(device_brand) as trace_brand,max(device_model) as trace_model,max(os) as trace_os,
      max(browser) as trace_browser,max(device_type) as trace_device_type
    from private.visit_trace
    where actor='human' and consent=true and visitor_id is not null
      and created_at>=p_since and created_at<p_until
    group by visitor_id
  ),
  session_rollup as (
    select
      session_key,
      max(visitor_id) as visitor_id,
      (array_agg(user_id order by created_at desc) filter(where user_id is not null))[1] as user_id,
      min(created_at) as first_seen,max(created_at) as last_seen,
      count(*)::integer as visit_events,
      count(distinct ref)::integer as distinct_pages,
      coalesce(array_agg(distinct ref order by ref) filter(where nullif(ref,'') is not null),array[]::text[]) as pages,
      (array_agg(nullif(meta->>'source','') order by created_at desc) filter(where nullif(meta->>'source','') is not null))[1] as source,
      (array_agg(nullif(meta->>'referrer_host','') order by created_at desc) filter(where nullif(meta->>'referrer_host','') is not null))[1] as referrer_host,
      (array_agg(nullif(meta->>'utm_campaign','') order by created_at desc) filter(where nullif(meta->>'utm_campaign','') is not null))[1] as campaign,
      (array_agg(nullif(meta->>'utm_medium','') order by created_at desc) filter(where nullif(meta->>'utm_medium','') is not null))[1] as medium,
      (array_agg(nullif(meta->>'device_type','') order by created_at desc) filter(where nullif(meta->>'device_type','') is not null))[1] as device_type,
      (array_agg(nullif(meta->>'device_brand','') order by created_at desc) filter(where nullif(meta->>'device_brand','') is not null))[1] as device_brand,
      (array_agg(nullif(meta->>'device_model','') order by created_at desc) filter(where nullif(meta->>'device_model','') is not null))[1] as device_model,
      (array_agg(nullif(meta->>'os','') order by created_at desc) filter(where nullif(meta->>'os','') is not null))[1] as os,
      (array_agg(nullif(meta->>'browser','') order by created_at desc) filter(where nullif(meta->>'browser','') is not null))[1] as browser,
      (array_agg(nullif(meta->>'browser_version','') order by created_at desc) filter(where nullif(meta->>'browser_version','') is not null))[1] as browser_version,
      (array_agg(nullif(meta->>'screen','') order by created_at desc) filter(where nullif(meta->>'screen','') is not null))[1] as screen,
      (array_agg(nullif(meta->>'lang','') order by created_at desc) filter(where nullif(meta->>'lang','') is not null))[1] as lang,
      (array_agg(nullif(meta->>'net','') order by created_at desc) filter(where nullif(meta->>'net','') is not null))[1] as net,
      (array_agg(nullif(meta->>'mode','') order by created_at desc) filter(where nullif(meta->>'mode','') is not null))[1] as mode,
      (array_agg(nullif(meta->>'timezone','') order by created_at desc) filter(where nullif(meta->>'timezone','') is not null))[1] as timezone,
      (array_agg(nullif(meta->>'item_id','') order by created_at desc) filter(where nullif(meta->>'item_id','') is not null))[1] as last_item,
      (array_agg(nullif(meta->>'search','') order by created_at desc) filter(where nullif(meta->>'search','') is not null))[1] as last_search
    from scoped group by session_key
  ),
  session_rows as (
    select s.*,p.username,p.first_name,p.last_name,p.city as profile_city,p.department as profile_department,
      u.email,u.created_at as account_created_at,u.email_confirmed_at,
      tr.network_city,tr.network_region,tr.region_code,tr.postal_code,tr.network_country,tr.network_timezone,
      coalesce(s.device_type,tr.trace_device_type) as final_device_type,
      coalesce(s.device_brand,tr.trace_brand) as final_device_brand,
      coalesce(s.device_model,tr.trace_model) as final_device_model,
      coalesce(s.os,tr.trace_os) as final_os,
      coalesce(s.browser,tr.trace_browser) as final_browser,
      coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),p.username,u.email,
        case when s.user_id is null then 'Visiteur anonyme' else 'Compte connecté' end) as visitor_label
    from session_rollup s
    left join public.profiles p on p.id=s.user_id
    left join auth.users u on u.id=s.user_id
    left join trace_rollup tr using(visitor_id)
  ),
  visit_rows as (
    select a.id,a.created_at,a.ref,a.visitor_id,a.user_id,a.meta,p.username,p.first_name,p.last_name,
      p.city as profile_city,p.department as profile_department,u.email,
      tr.network_city,tr.network_region,tr.network_country,
      coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),p.username,u.email,
        case when a.user_id is null then 'Visiteur anonyme' else 'Compte connecté' end) as visitor_label
    from scoped a
    left join public.profiles p on p.id=a.user_id
    left join auth.users u on u.id=a.user_id
    left join trace_rollup tr using(visitor_id)
  )
  select jsonb_build_object(
    'generated_at',now(),'since',p_since,'until',p_until,
    'summary',jsonb_build_object(
      'visit_events',(select count(*) from scoped),
      'sessions',(select count(*) from session_rollup),
      'identified_sessions',(select count(*) from session_rollup where user_id is not null),
      'anonymous_sessions',(select count(*) from session_rollup where user_id is null),
      'identified_accounts',(select count(distinct user_id) from scoped where user_id is not null),
      'latest_visit',(select max(created_at) from scoped)
    ),
    'sessions',coalesce((
      select jsonb_agg(jsonb_build_object(
        'session',case when visitor_id is null then 'Session sans identifiant' else left(visitor_id,14)||'…' end,
        'visitor_id',visitor_id,'user_id',user_id,'visitor_label',visitor_label,
        'username',username,'email',email,
        'account_created_at',account_created_at,'email_confirmed_at',email_confirmed_at,
        'account_status',case when user_id is not null then 'Compte connecté' else 'Visiteur anonyme / compte non vérifiable' end,
        'city',coalesce(network_city,profile_city),
        'department',coalesce(network_region,profile_department),
        'network_city',network_city,'network_region',network_region,'network_country',network_country,
        'region_code',region_code,'postal_code',postal_code,'network_timezone',network_timezone,
        'profile_city',profile_city,'profile_department',profile_department,
        'device_type',final_device_type,'brand',final_device_brand,'model',final_device_model,
        'os',final_os,'browser',final_browser,'browser_version',browser_version,
        'screen',screen,'lang',lang,'net',net,'mode',mode,'timezone',timezone,
        'first_seen',first_seen,'last_seen',last_seen,'visit_events',visit_events,
        'distinct_pages',distinct_pages,'pages',pages,
        'page_journey',coalesce((select jsonb_agg(jsonb_build_object('route',j.ref,'item',j.meta->>'item_id','search',j.meta->>'search','created_at',j.created_at) order by j.created_at) from (select a.ref,a.meta,a.created_at from scoped a where a.visitor_id=s.visitor_id order by a.created_at limit 100) j),'[]'::jsonb),
        'item',last_item,'search',last_search,
        'source',source,'referrer_host',referrer_host,'campaign',campaign,'medium',medium
      ) order by last_seen desc)
      from (select * from session_rows order by last_seen desc limit v_limit) s
    ),'[]'::jsonb),
    'recent_visits',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',id,'created_at',created_at,'page',coalesce(nullif(ref,''),'unknown'),
        'session',case when visitor_id is null then '—' else left(visitor_id,14)||'…' end,
        'visitor_id',visitor_id,'user_id',user_id,'visitor_label',visitor_label,
        'username',username,'email',email,
        'account_status',case when user_id is not null then 'Compte connecté' else 'Visiteur anonyme / compte non vérifiable' end,
        'city',coalesce(network_city,profile_city),'department',coalesce(network_region,profile_department),
        'network_city',network_city,'network_region',network_region,'network_country',network_country,
        'source',coalesce(nullif(meta->>'source',''),'Non collectée'),
        'referrer_host',meta->>'referrer_host',
        'utm_source',meta->>'utm_source','utm_medium',meta->>'utm_medium','utm_campaign',meta->>'utm_campaign',
        'device_type',meta->>'device_type','brand',meta->>'device_brand','model',meta->>'device_model',
        'os',meta->>'os','browser',meta->>'browser','browser_version',meta->>'browser_version',
        'screen',meta->>'screen','lang',meta->>'lang','net',meta->>'net','mode',meta->>'mode',
        'timezone',meta->>'timezone','item',meta->>'item_id','search',meta->>'search'
      ) order by created_at desc)
      from (select * from visit_rows order by created_at desc limit v_limit) v
    ),'[]'::jsonb),
    'collection_limits',jsonb_build_object(
      'anonymous_identity','Un visiteur non connecté est représenté par une session temporaire. Son e-mail et son compte ne sont pas déduits.',
      'network_identity','Aucune adresse IP brute n’est enregistrée dans activity_log. La trace technique conserve temporairement l’IP à des fins de sécurité, puis l’efface après 30 jours.',
      'device_details','Marque/modèle, type d’appareil, système et navigateur sont collectés uniquement après consentement. Les appareils qui ne communiquent pas leur modèle restent indiqués comme inconnus.',
      'location_details','Ville/région/pays réseau sont approximatifs et proviennent de l’adresse IP lorsque la trace consentie est disponible. La ville/département du profil est affichée séparément.'
    )
  ) into v_result;

  return v_result;
end;
$function$
;
