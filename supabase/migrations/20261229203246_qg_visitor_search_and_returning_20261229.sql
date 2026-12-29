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
      bool_or(is_returning) as returning,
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
      tr.returning as returning,
      (array_agg(nullif(meta->>'search','') order by created_at desc) filter(where nullif(meta->>'search','') is not null))[1] as search,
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
