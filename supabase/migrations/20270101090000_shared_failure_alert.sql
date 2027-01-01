-- Même panne chez au moins 3 personnes en une heure : une alerte, sans attendre une plainte.
do $migration$
declare
  v_def text := pg_get_functiondef('public.run_monitor()'::regprocedure);
  v_anchor constant text := '  -- 3 b. Commande en ligne';
  v_check constant text := $check$  -- 3 a ter. Même panne chez plusieurs personnes.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'site_failure_shared', 'orange', 'La même panne touche plusieurs personnes',
         jsonb_build_object('nombre', max(q.personnes), 'pannes', jsonb_agg(jsonb_build_object(
           'type', q.event, 'detail', q.detail, 'pages', q.pages, 'personnes', q.personnes) order by q.personnes desc))
  from (select t.event, t.detail, count(distinct t.ip) personnes, array_agg(distinct t.route) pages
        from private.visit_trace t
        where t.actor = 'human' and t.event in ('error','api_error','blank')
          and t.created_at > now() - interval '1 hour'
        group by t.event, t.detail having count(distinct t.ip) >= 3
        order by 3 desc limit 10) q
  having count(*) > 0;

$check$;
begin
  if position('site_failure_shared' in v_def) > 0 then return; end if;
  if position(v_anchor in v_def) = 0 then raise exception 'run_monitor : repère introuvable'; end if;
  execute replace(v_def, v_anchor, v_check || v_anchor);
end
$migration$;
