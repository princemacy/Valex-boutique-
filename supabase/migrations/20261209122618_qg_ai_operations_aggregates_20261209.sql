-- QG admin-only aggregate for AI routing, credits, media and service health.
-- The function returns aggregates only: no prompt/message text, user identifiers,
-- credentials, storage paths or provider secrets.
create or replace function public.admin_qg_ai_ops(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  d integer := least(greatest(coalesce(p_days,30),7),180);
  result jsonb;
begin
  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG avec double vérification.' using errcode='42501';
  end if;

  select jsonb_build_object(
    'generated_at', now(),
    'window_days', d,
    'usage', (
      select jsonb_build_object(
        'requests', count(*),
        'failures', count(*) filter (where l.ok is false),
        'avg_ms', round(coalesce(avg(l.ms),0)::numeric,1),
        'p95_ms', coalesce(percentile_cont(0.95) within group (order by l.ms),0),
        'providers', count(distinct l.provider)
      )
      from public.ai_log l
      where l.created_at >= now() - make_interval(days => d)
    ),
    'providers', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.requests desc),'[]'::jsonb)
      from (
        select l.provider, count(*) requests,
               count(*) filter (where l.ok is false) failures,
               round(coalesce(avg(l.ms),0)::numeric,1) avg_ms,
               max(l.created_at) last_seen
        from public.ai_log l
        where l.created_at >= now() - make_interval(days => d)
        group by l.provider
      ) x
    ),
    'modes', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.events desc),'[]'::jsonb)
      from (
        select coalesce(g.assistant_mode,'unknown') mode, count(*) events,
               count(*) filter (where lower(g.severity) in ('critical','error','high')) severe,
               max(g.created_at) last_seen
        from public.ai_guard_events g
        where g.created_at >= now() - make_interval(days => d)
        group by g.assistant_mode
      ) x
    ),
    'credits', jsonb_build_object(
      'holds', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.status),'[]'::jsonb)
        from (
          select h.status, count(*) holds, coalesce(sum(h.amount),0) units
          from public.credit_holds h
          where h.created_at >= now() - make_interval(days => d)
          group by h.status
        ) x
      ),
      'movements', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.kind),'[]'::jsonb)
        from (
          select m.kind, count(*) entries, coalesce(sum(m.delta),0) net_units
          from public.credit_movements m
          where m.created_at >= now() - make_interval(days => d)
          group by m.kind
        ) x
      )
    ),
    'media', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.kind,x.status),'[]'::jsonb)
      from (
        select coalesce(a.kind,'unknown') kind, coalesce(a.status,'unknown') status,
               count(*) assets, coalesce(sum(a.bytes),0) bytes
        from public.media_assets a
        where a.deleted_at is null
          and a.created_at >= now() - make_interval(days => d)
        group by a.kind,a.status
      ) x
    ),
    'services', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'service',s.service,'status',s.status,'reason',s.reason,
        'source',s.source,'updated_at',s.updated_at
      ) order by s.service),'[]'::jsonb)
      from public.service_status s
    )
  ) into result;
  return result;
end;
$function$;

revoke all on function public.admin_qg_ai_ops(integer) from public, anon;
grant execute on function public.admin_qg_ai_ops(integer) to authenticated, service_role;
