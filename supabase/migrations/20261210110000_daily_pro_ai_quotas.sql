-- Enforce daily included Pro AI quotas without changing monthly credit balances.
-- The daily allowance is derived from the existing monthly quota and plan duration:
-- ceil(monthly allowance / plan days). Monthly pro_quotas remains the hard ceiling.
-- Daily usage is shared by every member of a shared subscription and resets in Haiti
-- at midnight America/Port-au-Prince. Requests beyond this included daily allowance
-- can still proceed through the existing credit wallet.
create or replace function public.svc_pro_quota_consume(
  p_user uuid,
  p_metric text,
  p_amount integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  q record;
  v_rows integer := 0;
  v_day date;
  v_daily_limit integer;
  v_daily_task text;
  v_daily_used bigint := 0;
  v_new_daily integer := 0;
  v_daily_blocked boolean := false;
begin
  if p_user is null or p_metric is null
     or p_metric not in ('visual', 'voice_min')
     or p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_quota_request');
  end if;

  v_day := (now() at time zone 'America/Port-au-Prince')::date;

  for q in
    select
      pq.subscription_id,
      pq.allowance,
      s.owner_id,
      pp.days
    from public.pro_quotas as pq
    join public.pro_subscriptions as s
      on s.id = pq.subscription_id
     and s.status in ('active', 'grace')
    join public.pro_members as m
      on m.subscription_id = s.id
     and m.user_id = p_user
     and m.status = 'active'
    join public.pro_plans as pp
      on pp.code = s.plan_code
    where pq.metric = p_metric
      and pq.used + p_amount <= pq.allowance
      and s.expires_at >= now()
    order by s.expires_at
  loop
    v_daily_limit := greatest(
      1,
      ceil(q.allowance::numeric / greatest(coalesce(q.days, 30), 1))::integer
    );
    v_daily_task := 'pro_' || p_metric || ':' || q.subscription_id::text;

    -- Lock on subscription owner + subscription + metric: shared-plan members
    -- consume the same daily allowance, while unrelated subscriptions stay isolated.
    perform pg_advisory_xact_lock(
      hashtextextended(q.owner_id::text || ':' || v_daily_task, 0)
    );

    v_daily_used := 0;
    select coalesce(u.n, 0)
      into v_daily_used
      from public.ai_usage as u
     where u.user_id = q.owner_id
       and u.day = v_day
       and u.task = v_daily_task;

    if coalesce(v_daily_used, 0) + p_amount > v_daily_limit then
      v_daily_blocked := true;
      continue;
    end if;

    -- The monthly row is the second hard ceiling. Update it before writing the
    -- daily counter; both writes commit or roll back together.
    update public.pro_quotas
       set used = used + p_amount
     where subscription_id = q.subscription_id
       and metric = p_metric
       and used + p_amount <= allowance;

    get diagnostics v_rows = row_count;
    if v_rows <> 1 then
      continue;
    end if;

    insert into public.ai_usage as usage_counter(user_id, day, task, n)
    values (q.owner_id, v_day, v_daily_task, p_amount)
    on conflict (user_id, day, task)
    do update set n = public.ai_usage.n + excluded.n
    returning usage_counter.n into v_new_daily;

    return jsonb_build_object(
      'ok', true,
      'subscription_id', q.subscription_id,
      'daily_limit', v_daily_limit,
      'daily_used', v_new_daily
    );
  end loop;

  if v_daily_blocked then
    return jsonb_build_object('ok', false, 'error', 'daily_limit_reached');
  end if;

  return jsonb_build_object('ok', false, 'error', 'quota_unavailable');
end;
$function$;

revoke all on function public.svc_pro_quota_consume(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.svc_pro_quota_consume(uuid, text, integer) to service_role;
