-- Lot 3, visiteurs : essais automatiques écartés, opérateur, pages lentes ou blanches,
-- adresse IP complète dans le QG, durée de garde et résumé de chaque semaine.

-- 1. Les essais du code (GitHub, navigateur sans écran) ne sont pas des visiteurs.
create or replace function private.is_automated_request()
returns boolean language plpgsql stable set search_path = pg_catalog, pg_temp as $$
declare h jsonb;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then return false; end;
  return coalesce(h->>'origin','') ~ '^https?://(127\.0\.0\.1|localhost)(:|/|$)'
      or coalesce(h->>'referer','') ~ '^https?://(127\.0\.0\.1|localhost)(:|/|$)'
      or coalesce(h->>'user-agent','') ilike '%HeadlessChrome%';
end $$;
revoke all on function private.is_automated_request() from public, anon, authenticated;

do $m$
declare f text; d text; a text;
begin
  foreach f in array array['public.record_activity(text,text,text)','public.record_activity_attributed(text,text,text,jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('is_automated_request' in d) > 0 then continue; end if;
    a := case when position($q$  perform private.take_limit('activity', 60);$q$ in d) > 0
              then $q$  perform private.take_limit('activity', 60);$q$
              else $q$  perform private.take_limit('activity',60);$q$ end;
    if position(a in d) = 0 then raise exception '% : repère introuvable', f; end if;
    execute replace(d, a, '  if private.is_automated_request() then return; end if;' || chr(10) || a);
  end loop;
end $m$;

-- Les 35 visites d'essai du 31 décembre sont gardées, mais ne comptent plus.
update public.activity_log set kind = 'visit_test'
where kind = 'visit' and user_id is null
  and meta->>'os' = 'Linux' and meta->>'timezone' = 'UTC'
  and meta->>'screen' = '384x854' and meta->>'browser_version' = '159.0.8154.6';

-- 2. Nouvelles mesures.
alter table private.visit_trace add column if not exists operator text, add column if not exists load_ms integer;
alter table private.visit_trace drop constraint if exists visit_trace_event_check;
alter table private.visit_trace add constraint visit_trace_event_check
  check (event in ('page','leave','click','dead','rage','error','api_error','notfound','blank'));

do $m$
declare d text;
  procedure_missing text := 'repère introuvable dans ';
begin
  d := pg_get_functiondef('public.record_trace(text,jsonb)'::regprocedure);
  if position('load_ms' in d) = 0 then
    if position('event,detail,duration_ms,scroll,screen,lang,net,mode,is_returning' in d) = 0
       or position($q$(p->>'returning')::boolean end$q$ in d) = 0
       or position($q$('error','api_error','notfound')$q$ in d) = 0 then
      raise exception '%', procedure_missing || 'record_trace'; end if;
    d := replace(d, 'event,detail,duration_ms,scroll,screen,lang,net,mode,is_returning',
                    'event,detail,duration_ms,scroll,screen,lang,net,mode,is_returning,operator,load_ms');
    d := replace(d, $q$(p->>'returning')::boolean end$q$, $q$(p->>'returning')::boolean end,
    case when v_full then left(p->>'operator',80) end,
    case when v_full and p->>'load_ms' is not null then least((p->>'load_ms')::int,120000) end$q$);
    d := replace(d, $q$('error','api_error','notfound')$q$, $q$('error','api_error','notfound','blank')$q$);
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_qg_trace(timestamptz,timestamptz)'::regprocedure);
  if position('load_seconds' in d) = 0 then
    if position('bool_or(is_returning) as returning,' in d) = 0
       or position('      tr.returning as returning,' in d) = 0
       or position('as scroll,' in d) = 0
       or position($q$    'funnel',(select$q$ in d) = 0 then
      raise exception '%', procedure_missing || 'admin_qg_trace'; end if;
    d := replace(d, 'bool_or(is_returning) as returning,', 'bool_or(is_returning) as returning,
      (array_agg(host(ip) order by created_at desc) filter(where ip is not null))[1] as ip,
      (array_agg(operator order by created_at desc) filter(where operator is not null))[1] as operator,');
    d := replace(d, '      tr.returning as returning,', '      tr.returning as returning,tr.ip,tr.operator,');
    d := replace(d, 'as scroll,', $q$as scroll,
      (select round(avg(t5.load_ms)/1000.0,1) from t t5
        where t5.actor='human' and t5.route=h.route and t5.load_ms is not null) as load_seconds,$q$);
    d := replace(d, $q$    'funnel',(select$q$, $q$    'avg_seconds',(select round(avg(seconds)) from s where seconds>0),
    'measured',(select count(*) from s where seconds>0),
    'left_fast',(select count(*) from s where seconds>0 and seconds<10 and pages<=1),
    'funnel',(select$q$);
    d := replace(d, $q$('dead','rage','error','api_error','notfound')$q$, $q$('dead','rage','error','api_error','notfound','blank')$q$);
    execute d;
  end if;

  d := pg_get_functiondef('public.admin_qg_trace_person(text)'::regprocedure);
  if position('host(t.ip) as ip' in d) = 0 then
    if d !~ 'case\s+when t\.ip is null then null.*?end as ip' then
      raise exception '%', procedure_missing || 'admin_qg_trace_person'; end if;
    execute regexp_replace(d, 'case\s+when t\.ip is null then null.*?end as ip', 'host(t.ip) as ip');
  end if;

  d := pg_get_functiondef('public.admin_qg_bot_details(timestamptz,timestamptz,integer)'::regprocedure);
  if position($q$'ip', host(ip)$q$ in d) = 0 then
    if position($q$          'ip_masked',$q$ in d) = 0 then
      raise exception '%', procedure_missing || 'admin_qg_bot_details'; end if;
    execute replace(d, $q$          'ip_masked',$q$, $q$          'ip', host(ip),
          'ip_masked',$q$);
  end if;
end $m$;

-- 3. Garde de l'adresse IP : 30 jours, 90 jours pour une visite suspecte ou un robot inconnu.
do $m$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('valex-trace-purge', '17 3 * * *', $c$
  update private.visit_trace set ip = null where ip is not null
    and created_at < now() - case when actor in ('suspect','bot') then interval '90 days' else interval '30 days' end;
  delete from private.visit_trace where created_at < now() - interval '180 days';
$c$);
  end if;
end $m$;

-- 4. Résumé de la semaine : ce qui marche, ce qui bloque, quoi améliorer.
create table if not exists private.weekly_visit_reports (
  week_start date primary key,
  lines jsonb not null,
  numbers jsonb not null,
  created_at timestamptz not null default now()
);
alter table private.weekly_visit_reports enable row level security;
revoke all on private.weekly_visit_reports from public, anon, authenticated;

create or replace function private.build_weekly_visit_report(p_since timestamptz, p_until timestamptz)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public, private, pg_temp as $$
declare
  v_lines text[] := '{}'; v_now int; v_before int; v_seconds int; r record;
  v_visit int; v_product int; v_cart int; v_pay int; v_done int; v_signups int;
begin
  select count(distinct visitor_id) into v_before from public.activity_log
   where kind='visit' and created_at >= p_since - (p_until - p_since) and created_at < p_since;
  select count(*), count(*) filter (where step>=2), count(*) filter (where step>=3),
         count(*) filter (where step>=4), count(*) filter (where step>=5)
    into v_visit, v_product, v_cart, v_pay, v_done
  from (select visitor_id, max(case ref when 'order_done' then 5 when 'checkout' then 4 when 'payment' then 4
          when 'cart' then 3 when 'product' then 2 else 1 end) step
        from public.activity_log where kind='visit' and visitor_id is not null
          and created_at >= p_since and created_at < p_until group by visitor_id) s;
  v_now := v_visit;
  select count(*) into v_signups from public.activity_log where kind='signup' and created_at >= p_since and created_at < p_until;
  select round(avg(s))::int into v_seconds from (select sum(duration_ms)/1000.0 s from private.visit_trace
    where actor='human' and event='leave' and visitor_id is not null and created_at >= p_since and created_at < p_until
    group by visitor_id) q;

  v_lines := v_lines || format('%s visites cette semaine, contre %s la semaine d’avant, et %s inscription(s).', v_now, v_before, v_signups);
  if v_seconds is not null then
    v_lines := v_lines || format('Temps moyen par visite : %s min %s s.', v_seconds/60, v_seconds%60);
  end if;
  if v_visit > 0 then
    select * into r from (values
      ('entre l’arrivée et un produit', v_visit, v_product, 'Mettre les produits les plus demandés tout en haut de l’accueil.'),
      ('entre le produit et le panier', v_product, v_cart, 'Vérifier les photos, le prix et les frais de livraison sur les fiches.'),
      ('entre le panier et la commande', v_cart, v_pay, 'Afficher le total avec la livraison dès le panier.'),
      ('entre la commande et la confirmation', v_pay, v_done, 'Regarder les paiements échoués et le solde des portefeuilles.')
    ) x(etape, a, b, conseil) where a > 0 and a > b order by b::numeric/a, a desc limit 1;
    if found then
      v_lines := v_lines || format('Plus grosse perte : %s, %s personne(s) sur %s. À faire : %s', r.etape, r.a - r.b, r.a, r.conseil);
    end if;
  end if;
  select event, coalesce(route,'page inconnue') route, coalesce(detail,'') detail, count(*) n into r
    from private.visit_trace where actor='human' and event in ('dead','rage','error','api_error','notfound','blank')
     and created_at >= p_since and created_at < p_until group by 1,2,3 order by count(*) desc limit 1;
  if found then
    v_lines := v_lines || format('À réparer d’abord : %s sur %s, %s fois%s.',
      case r.event when 'dead' then 'bouton sans effet' when 'rage' then 'clics d’énervement' when 'blank' then 'page blanche'
        when 'api_error' then 'erreur du serveur' when 'notfound' then 'page introuvable' else 'erreur' end,
      r.route, r.n, case when r.detail='' then '' else ' (« '||left(r.detail,80)||' »)' end);
  end if;
  select route, round(avg(load_ms)/1000.0,1) s, count(*) n into r from private.visit_trace
   where actor='human' and load_ms is not null and route is not null and created_at >= p_since and created_at < p_until
   group by route having count(*) >= 3 and avg(load_ms) > 4000 order by avg(load_ms) desc limit 1;
  if found then v_lines := v_lines || format('Page la plus lente : %s, %s secondes en moyenne.', r.route, r.s); end if;
  select coalesce(meta->>'source','direct') src, count(distinct visitor_id) n into r from public.activity_log
   where kind='visit' and meta ? 'source' and created_at >= p_since and created_at < p_until group by 1 order by 2 desc limit 1;
  if found then v_lines := v_lines || format('Première provenance connue : %s, %s visite(s).', r.src, r.n); end if;

  return jsonb_build_object('lines', to_jsonb(v_lines), 'numbers', jsonb_build_object(
    'visits',v_visit,'before',v_before,'product',v_product,'cart',v_cart,'checkout',v_pay,'done',v_done,
    'signups',v_signups,'avg_seconds',v_seconds));
end $$;

create or replace function private.weekly_visit_report_run() returns void
language plpgsql security definer set search_path = pg_catalog, public, private, pg_temp as $$
declare
  v_start timestamptz := (date_trunc('week', now() at time zone 'America/Port-au-Prince') - interval '7 days') at time zone 'America/Port-au-Prince';
  v_day date := (v_start at time zone 'America/Port-au-Prince')::date;
  r jsonb;
begin
  r := private.build_weekly_visit_report(v_start, v_start + interval '7 days');
  insert into private.weekly_visit_reports(week_start, lines, numbers) values (v_day, r->'lines', r->'numbers')
  on conflict (week_start) do update set lines = excluded.lines, numbers = excluded.numbers, created_at = now();
  insert into public.notifications(user_id, kind, title, body, data, dedupe_key)
  select p.id, 'weekly_visits', 'VAlex — résumé de la semaine',
         left(concat_ws(' ', r->'lines'->>0, r->'lines'->>1, r->'lines'->>2), 400),
         jsonb_build_object('url','/#/qg','tag','weekly-visits'), 'weekly-visits:'||v_day||':'||p.id
  from public.profiles p where p.role='admin' on conflict (dedupe_key) do nothing;
end $$;

create or replace function public.admin_weekly_visits() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, private, pg_temp as $$
begin
  if public.is_admin() is not true or public.current_aal() is distinct from 'aal2' then
    raise exception 'Accès réservé au QG administrateur avec MFA AAL2.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'current', private.build_weekly_visit_report(now() - interval '7 days', now()),
    'past', coalesce((select jsonb_agg(to_jsonb(w) order by w.week_start desc) from
      (select week_start, lines, numbers from private.weekly_visit_reports order by week_start desc limit 8) w), '[]'::jsonb));
end $$;
revoke all on function private.build_weekly_visit_report(timestamptz,timestamptz), private.weekly_visit_report_run(), public.admin_weekly_visits() from public, anon, authenticated;
grant execute on function public.admin_weekly_visits() to authenticated;

do $m$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('valex-weekly-visits', '7 12 * * 1', 'select private.weekly_visit_report_run();');
  end if;
end $m$;
