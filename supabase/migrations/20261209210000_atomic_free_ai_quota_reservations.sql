-- Reserve non-billed AI quotas under a per-user/task transaction lock.
-- This prevents concurrent requests from passing the same read-before-write check.
create or replace function public.svc_ai_usage_reserve(
  p_user uuid,
  p_task text,
  p_limit integer,
  p_day date,
  p_lifetime boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_used bigint := 0;
  v_new integer := 0;
begin
  if p_user is null or nullif(btrim(p_task), '') is null
     or p_limit is null or p_limit < 1 or p_day is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_quota_request', 'used', 0);
  end if;

  -- A single lock serializes daily and lifetime checks for the same user/task.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_task, 0));

  if p_lifetime then
    select coalesce(sum(n), 0)::bigint
      into v_used
      from public.ai_usage
     where user_id = p_user and task = p_task;
  else
    select coalesce(max(n), 0)::bigint
      into v_used
      from public.ai_usage
     where user_id = p_user and task = p_task and day = p_day;
  end if;

  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'code', 'limit_reached', 'used', v_used, 'limit', p_limit);
  end if;

  insert into public.ai_usage(user_id, day, task, n)
  values (p_user, p_day, p_task, 1)
  on conflict (user_id, day, task)
  do update set n = public.ai_usage.n + 1
  returning n into v_new;

  return jsonb_build_object('ok', true, 'used', v_used, 'count', v_new, 'limit', p_limit);
end;
$function$;

create or replace function public.svc_ai_usage_release(
  p_user uuid,
  p_task text,
  p_day date
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_rows integer := 0;
begin
  if p_user is null or nullif(btrim(p_task), '') is null or p_day is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_quota_request');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_task, 0));

  update public.ai_usage
     set n = n - 1
   where user_id = p_user and task = p_task and day = p_day and n > 0;

  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', v_rows = 1, 'released', v_rows = 1);
end;
$function$;

revoke all on function public.svc_ai_usage_reserve(uuid, text, integer, date, boolean) from public, anon, authenticated;
revoke all on function public.svc_ai_usage_release(uuid, text, date) from public, anon, authenticated;
grant execute on function public.svc_ai_usage_reserve(uuid, text, integer, date, boolean) to service_role;
grant execute on function public.svc_ai_usage_release(uuid, text, date) to service_role;
