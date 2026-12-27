create or replace function public.admin_qg_internal_quota_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = 'pg_catalog','public','private','pg_temp'
as $function$
declare
  v_day date := (now() at time zone 'America/Port-au-Prince')::date;
  v_bria integer := coalesce((select calls from private.ai_bria_daily_usage where usage_day = v_day),0);
  v_visual jsonb;
  v_windows jsonb;
  v_discovery jsonb;
begin
  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;

  select coalesce(jsonb_object_agg(
    provider,
    jsonb_build_object(
      'requests', greatest(coalesce(requests,0),0),
      'window_started_at', window_started_at,
      'updated_at', updated_at
    )
  ),'{}'::jsonb)
  into v_windows
  from public.product_image_provider_usage
  where provider in ('gemini_vision','pixabay','google_images');

  select jsonb_build_object(
    'requests', coalesce(sum(requests),0),
    'active_users', count(*) filter(where requests > 0),
    'max_user_requests', coalesce(max(requests),0)
  )
  into v_discovery
  from public.product_image_discovery_usage
  where usage_day = v_day;

  select v_windows->'gemini_vision' into v_visual;

  return jsonb_build_object(
    'day', v_day,
    'bria_calls', coalesce(v_bria,0),
    'gemini_vision', coalesce(v_visual,'{}'::jsonb),
    'provider_windows', coalesce(v_windows,'{}'::jsonb),
    'image_discovery_daily', coalesce(v_discovery,'{"requests":0,"active_users":0}'::jsonb)
  );
end;
$function$;
revoke all on function public.admin_qg_internal_quota_state() from public, anon;
grant execute on function public.admin_qg_internal_quota_state() to authenticated;