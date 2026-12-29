-- VAlex visitor telemetry schema and consented first-party metadata.

alter table private.visit_trace enable row level security;

revoke all on table private.visit_trace from public, anon, authenticated;

alter table private.visit_trace add column if not exists device_type text, add column if not exists region_code text, add column if not exists postal_code text, add column if not exists timezone text, add column if not exists browser_version text, add column if not exists platform_version text, add column if not exists referrer_host text, add column if not exists utm_source text, add column if not exists utm_medium text, add column if not exists utm_content text, add column if not exists utm_term text;

create index if not exists visit_trace_actor_event_time on private.visit_trace(actor, event, created_at desc);

create index if not exists activity_log_visit_visitor_time on public.activity_log(visitor_id, created_at desc) where kind = 'visit';

CREATE OR REPLACE FUNCTION public.record_activity_attributed(p_kind text, p_ref text DEFAULT NULL::text, p_visitor text DEFAULT NULL::text, p_attribution jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_source text;
  v_referrer_host text;
  v_utm_source text;
  v_utm_medium text;
  v_utm_campaign text;
  v_utm_content text;
  v_utm_term text;
  v_device_type text;
  v_device_brand text;
  v_device_model text;
  v_os text;
  v_browser text;
  v_browser_version text;
  v_platform_version text;
  v_screen text;
  v_lang text;
  v_net text;
  v_mode text;
  v_timezone text;
  v_item text;
  v_search text;
  v_raw text;
  v_meta jsonb;
begin
  if p_kind is distinct from 'visit' then
    raise exception 'Action inconnue.' using errcode='22023';
  end if;

  if p_ref is null or p_ref !~ '^[a-z0-9_-]{1,60}$' then
    raise exception 'Route invalide.' using errcode='22023';
  end if;

  if p_visitor is null or p_visitor !~ '^s_[A-Za-z0-9-]{1,62}$' then
    raise exception 'Identifiant de session invalide.' using errcode='22023';
  end if;

  v_raw := lower(btrim(coalesce(p_attribution->>'referrer_host','')));
  if length(v_raw) <= 120
     and v_raw ~ '\.'
     and v_raw ~ '^[a-z0-9.-]+$' then
    v_referrer_host := v_raw;
  end if;
  if v_referrer_host = 'valexboutique.store'
     or v_referrer_host like '%.valexboutique.store' then
    v_referrer_host := null;
  end if;

  v_raw := btrim(coalesce(p_attribution->>'utm_source',''));
  if length(v_raw) <= 120 and v_raw !~ '[@:/?#]'
     and v_raw !~ '^[+0-9 ().-]{8,}$' and v_raw !~ '[0-9]{8,}' then
    v_utm_source := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),100),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'utm_medium',''));
  if length(v_raw) <= 120 and v_raw !~ '[@:/?#]'
     and v_raw !~ '^[+0-9 ().-]{8,}$' and v_raw !~ '[0-9]{8,}' then
    v_utm_medium := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),100),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'utm_campaign',''));
  if length(v_raw) <= 120 and v_raw !~ '[@:/?#]'
     and v_raw !~ '^[+0-9 ().-]{8,}$' and v_raw !~ '[0-9]{8,}' then
    v_utm_campaign := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),120),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'utm_content',''));
  if length(v_raw) <= 120 and v_raw !~ '[@:/?#]'
     and v_raw !~ '^[+0-9 ().-]{8,}$' and v_raw !~ '[0-9]{8,}' then
    v_utm_content := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),120),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'utm_term',''));
  if length(v_raw) <= 120 and v_raw !~ '[@:/?#]'
     and v_raw !~ '^[+0-9 ().-]{8,}$' and v_raw !~ '[0-9]{8,}' then
    v_utm_term := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),120),'');
  end if;

  v_source := coalesce(v_utm_source,v_referrer_host,'direct');

  v_raw := lower(btrim(coalesce(p_attribution->>'device_type','')));
  if v_raw in ('mobile','tablet','desktop','unknown') then v_device_type := v_raw; end if;

  v_raw := btrim(coalesce(p_attribution->>'device_brand',''));
  if length(v_raw) <= 40 and v_raw !~ '[@/]' and v_raw !~ '[0-9]{8,}' then
    v_device_brand := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),40),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'device_model',''));
  if length(v_raw) <= 60 and v_raw !~ '[@/]' and v_raw !~ '[0-9]{8,}' then
    v_device_model := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),60),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'os',''));
  if length(v_raw) <= 40 and v_raw !~ '[@/]' then
    v_os := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),40),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'browser',''));
  if length(v_raw) <= 40 and v_raw !~ '[@/]' then
    v_browser := nullif(left(regexp_replace(v_raw,'[^[:alnum:]_. -]','','g'),40),'');
  end if;

  v_raw := btrim(coalesce(p_attribution->>'browser_version',''));
  if length(v_raw) <= 24 and v_raw ~ '^[0-9A-Za-z._+-]+$' then
    v_browser_version := v_raw;
  end if;

  v_raw := btrim(coalesce(p_attribution->>'platform_version',''));
  if length(v_raw) <= 24 and v_raw ~ '^[0-9A-Za-z._+-]+$' then
    v_platform_version := v_raw;
  end if;

  v_raw := btrim(coalesce(p_attribution->>'screen',''));
  if v_raw ~ '^[0-9]{2,5}x[0-9]{2,5}$' then v_screen := v_raw; end if;

  v_raw := btrim(coalesce(p_attribution->>'lang',''));
  if v_raw ~ '^[A-Za-z-]{2,12}$' then v_lang := v_raw; end if;

  v_raw := lower(btrim(coalesce(p_attribution->>'net','')));
  if v_raw ~ '^[a-z0-9-]{2,8}$' then v_net := v_raw; end if;

  v_raw := lower(btrim(coalesce(p_attribution->>'mode','')));
  if v_raw in ('installee','navigateur') then v_mode := v_raw; end if;

  v_raw := btrim(coalesce(p_attribution->>'timezone',''));
  if length(v_raw) <= 80 and v_raw ~ '^[A-Za-z_+-]+(/[A-Za-z0-9_+-]+){0,4}$' then
    v_timezone := v_raw;
  end if;

  v_raw := btrim(coalesce(p_attribution->>'item_id',''));
  if v_raw ~ '^[A-Za-z0-9_-]{1,80}$' then v_item := v_raw; end if;

  v_raw := btrim(coalesce(p_attribution->>'search',''));
  if length(v_raw) <= 80 and v_raw !~ '@'
     and v_raw !~ '[0-9]{8,}' and v_raw !~ '^[+0-9 ().-]{8,}$' then
    v_search := nullif(left(regexp_replace(v_raw,'[[:cntrl:]]','','g'),80),'');
  end if;

  -- Only allow-listed, consented device/context data is stored. No raw IP,
  -- full user-agent, full URL, email, phone, or GPS coordinates are accepted.
  v_meta := jsonb_strip_nulls(jsonb_build_object(
    'source',v_source,
    'referrer_host',v_referrer_host,
    'utm_source',v_utm_source,
    'utm_medium',v_utm_medium,
    'utm_campaign',v_utm_campaign,
    'utm_content',v_utm_content,
    'utm_term',v_utm_term,
    'device_type',v_device_type,
    'device_brand',v_device_brand,
    'device_model',v_device_model,
    'os',v_os,
    'browser',v_browser,
    'browser_version',v_browser_version,
    'platform_version',v_platform_version,
    'screen',v_screen,
    'lang',v_lang,
    'net',v_net,
    'mode',v_mode,
    'timezone',v_timezone,
    'item_id',v_item,
    'search',v_search,
    'analytics_consent',true
  ));

  perform private.take_limit('activity',60);

  insert into public.activity_log(kind,user_id,visitor_id,ref,meta)
  values ('visit',auth.uid(),p_visitor,p_ref,v_meta);
end;
$function$


revoke all on function public.record_activity_attributed(text,text,text,jsonb) from public;

grant execute on function public.record_activity_attributed(text,text,text,jsonb) to anon, authenticated;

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
        'distinct_pages',distinct_pages,'pages',pages,'item',last_item,'search',last_search,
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


revoke all on function public.admin_qg_visitor_details(timestamptz,timestamptz,integer) from public, anon;

grant execute on function public.admin_qg_visitor_details(timestamptz,timestamptz,integer) to authenticated;
