-- Alerte si les visites sont comptées mais que la mesure détaillée ne reçoit plus rien.
-- (La mesure est restée muette du 30 au 31 décembre 2026 sans que personne ne soit prévenu.)
do $migration$
declare
  v_def text := pg_get_functiondef('public.run_monitor()'::regprocedure);
  v_anchor constant text := '  -- 3 b. Commande en ligne';
  v_check constant text := $check$  -- 3 a bis. Mesure des visiteurs muette alors que des personnes viennent.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'visit_measure_silent', 'orange',
         'La mesure des visiteurs ne reçoit plus rien',
         jsonb_build_object('nombre', v.n, 'periode', '3 heures')
  from (select count(*) n from public.activity_log
        where kind = 'visit' and created_at > now() - interval '3 hours') v
  where v.n >= 10
    and not exists (select 1 from private.visit_trace t
                    where t.actor = 'human' and t.created_at > now() - interval '3 hours');

$check$;
begin
  if position('visit_measure_silent' in v_def) > 0 then return; end if;
  if position(v_anchor in v_def) = 0 then
    raise exception 'run_monitor : repère introuvable';
  end if;
  execute replace(v_def, v_anchor, v_check || v_anchor);
end
$migration$;
