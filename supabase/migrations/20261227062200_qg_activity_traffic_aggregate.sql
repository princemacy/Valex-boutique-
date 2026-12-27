create or replace function public.admin_qg_activity_traffic(
  p_since timestamptz,
  p_until timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'pg_catalog','public','pg_temp'
as $function$
declare
  v_result jsonb;
begin
  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;
  if p_since is null or p_until is null or p_until <= p_since
     or p_until - p_since > interval '366 days' then
    raise exception 'Période de statistiques invalide.' using errcode='22023';
  end if;

  select jsonb_build_object(
    'recorded_events', coalesce((select count(*) from public.activity_log
      where kind='visit' and created_at >= p_since and created_at < p_until),0),
    'session_ids', coalesce((select count(distinct visitor_id) from public.activity_log
      where kind='visit' and visitor_id is not null and created_at >= p_since and created_at < p_until),0),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by n desc)
      from (select coalesce(nullif(meta->>'source',''),'Non collectée') name,count(*) n
        from public.activity_log where kind='visit' and created_at >= p_since and created_at < p_until
        group by 1 order by 2 desc limit 20) x),'[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by n desc)
      from (select meta->>'referrer_host' name,count(*) n
        from public.activity_log where kind='visit' and created_at >= p_since and created_at < p_until
          and nullif(meta->>'referrer_host','') is not null
        group by 1 order by 2 desc limit 20) x),'[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by n desc)
      from (select meta->>'utm_campaign' name,count(*) n
        from public.activity_log where kind='visit' and created_at >= p_since and created_at < p_until
          and nullif(meta->>'utm_campaign','') is not null
        group by 1 order by 2 desc limit 20) x),'[]'::jsonb),
    'mediums', coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by n desc)
      from (select meta->>'utm_medium' name,count(*) n
        from public.activity_log where kind='visit' and created_at >= p_since and created_at < p_until
          and nullif(meta->>'utm_medium','') is not null
        group by 1 order by 2 desc limit 20) x),'[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('name',name,'count',n) order by n desc)
      from (select
        case
          when ref like '#error%' then 'auth_error'
          when ref like '#/%' then coalesce(nullif(split_part(split_part(substr(ref,3), '/',1),'?',1),''),'home')
          when ref like '#%' then 'other'
          else coalesce(nullif(left(ref,60),''),'unknown')
        end as name,
        count(*) n
        from public.activity_log where kind='visit' and created_at >= p_since and created_at < p_until
        group by 1 order by 2 desc limit 20) x),'[]'::jsonb),
    'attribution_note',
      'Référents et campagnes collectés après consentement. Les données antérieures ne contiennent pas toujours ces champs. Identifiant de session temporaire uniquement.'
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.admin_qg_activity_traffic(timestamptz,timestamptz) from public, anon;
grant execute on function public.admin_qg_activity_traffic(timestamptz,timestamptz) to authenticated;