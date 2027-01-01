-- Lot 2 : un seul journal. Les journaux existants continuent d'écrire chez eux ;
-- chaque nouvelle ligne est recopiée ici une seule fois, au même format.
-- Une panne du journal ne bloque jamais une commande ou un paiement.
-- Adresse IP : seulement pour l'argent, la sécurité, les commandes et le QG.
-- Les visites restent sans adresse IP tant que la page Confidentialité ne le dit pas.

create table if not exists private.journal (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  visitor_id text,
  action text not null,
  target_type text,
  target_id text,
  service text not null,
  quantity numeric,
  unit text,
  cost_cents bigint,
  result text not null default 'ok',
  error text,
  ip text,
  country text,
  source_table text not null,
  source_key text not null,
  unique (source_table, source_key)
);
create index if not exists journal_actor_idx on private.journal(actor_id, id desc);
create index if not exists journal_service_idx on private.journal(service, id desc);
create index if not exists journal_at_idx on private.journal(at);
create index if not exists journal_at_id_idx on private.journal(at desc, id desc);
alter table private.journal enable row level security;
revoke all on private.journal from public, anon, authenticated, service_role;

-- Masque emails, numéros et clés avant d'écrire une erreur.
create or replace function private.journal_clean(p_text text)
returns text
language sql
immutable
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select nullif(left(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''),
    '(eyJ|sb_|Bearer\s+|vax_live_)[A-Za-z0-9._-]+', '[masqué]', 'g'),
    '[^\s@]+@[^\s@]+', '[email]', 'g'),
    '\+?[0-9][0-9 .-]{6,}[0-9]', '[numéro]', 'g'), 240), '');
$function$;

create or replace function private.journal_row(p_table text, r jsonb, p_live boolean)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  j private.journal%rowtype;
  h jsonb := '{}'::jsonb;
  v_ip boolean := false;
begin
  j.at := coalesce((r->>'created_at')::timestamptz, now());
  j.source_table := p_table;
  j.source_key := r->>'id';
  j.result := 'ok';

  if p_table = 'activity_log' then
    -- Les étapes d'une commande viennent de order_events : pas de doublon.
    if r->>'kind' like 'order\_%' then return; end if;
    j.actor_id := (r->>'user_id')::uuid; j.visitor_id := r->>'visitor_id';
    j.action := r->>'kind';
    j.service := case when r->>'kind' = 'visit' then 'visite' when r->>'kind' = 'order' then 'commande' else 'boutique' end;
    j.target_type := case when r->>'kind' = 'visit' then 'page' else 'objet' end;
    j.target_id := case when r->>'kind' = 'signup' then null else left(r->>'ref', 120) end;
    v_ip := r->>'kind' <> 'visit';
  elsif p_table = 'admin_logs' then
    j.actor_id := (r->>'admin_id')::uuid; j.action := r->>'action'; j.service := 'administration';
    j.target_type := r->>'target_type'; j.target_id := r->>'target_id'; v_ip := true;
  elsif p_table = 'security_events' then
    j.actor_id := (r->>'actor_id')::uuid; j.action := r->>'event_type'; j.service := 'sécurité';
    j.target_type := r->>'target_type'; j.target_id := r->>'target_id'; j.ip := r->>'ip';
    j.result := case when r->>'event_type' ~ '(failed|blocked|refus)' then 'refusé' else 'ok' end; v_ip := true;
  elsif p_table = 'order_events' then
    j.actor_id := (r->>'actor_id')::uuid; j.action := r->>'status'; j.service := 'commande';
    j.target_type := 'commande'; j.target_id := r->>'order_id'; v_ip := true;
  elsif p_table = 'ledger_transactions' then
    j.actor_id := (r->>'created_by')::uuid; j.action := r->>'kind'; j.service := 'argent';
    j.target_type := case when r->>'order_id' is not null then 'commande' else 'opération' end;
    j.target_id := coalesce(r->>'order_id', r->>'id');
    j.quantity := round((r->>'amount_cents')::numeric / 100, 2); j.unit := coalesce(r->>'currency', 'HTG'); v_ip := true;
  elsif p_table = 'ai_log' then
    j.actor_id := (r->>'user_id')::uuid; j.action := r->>'task'; j.service := 'IA';
    j.target_type := 'fournisseur'; j.target_id := r->>'provider';
    j.quantity := (r->>'ms')::numeric; j.unit := 'ms';
    j.result := case when (r->>'ok')::boolean then 'ok' else 'erreur' end; j.error := private.journal_clean(r->>'err');
  elsif p_table = 'ai_guard_events' then
    j.actor_id := (r->>'user_id')::uuid; j.action := r->>'event_code'; j.service := 'IA';
    j.target_type := 'fournisseur'; j.target_id := r->>'provider';
    j.result := case when r->>'severity' in ('error', 'critical', 'high') then 'erreur' else 'ok' end;
  elsif p_table = 'client_errors' then
    j.actor_id := (r->>'user_id')::uuid; j.action := 'erreur_page'; j.service := 'site';
    j.target_type := 'page'; j.target_id := left(r->>'page', 120);
    j.result := 'erreur'; j.error := private.journal_clean(r->>'message');
  elsif p_table = 'notification_outbox' then
    -- Une ligne par email, mise à jour quand son état change.
    select n.user_id, n.kind into j.actor_id, j.action from public.notifications n where n.id = (r->>'notification_id')::uuid;
    j.action := coalesce(j.action, 'email'); j.service := 'email';
    j.target_type := 'email'; j.target_id := r->>'id'; j.quantity := (r->>'attempts')::numeric; j.unit := 'essais';
    j.result := case r->>'status' when 'sent' then 'envoyé' when 'failed' then 'erreur' when 'skipped' then 'ignoré' else 'en attente' end;
    j.error := private.journal_clean(r->>'last_error');
  else
    return;
  end if;

  if p_live and v_ip then
    begin
      h := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
      j.ip := coalesce(j.ip, nullif(left(h->>'cf-connecting-ip', 60), ''));
      j.country := nullif(left(h->>'cf-ipcountry', 2), '');
    exception when others then null;
    end;
  end if;

  insert into private.journal(at, actor_id, visitor_id, action, target_type, target_id, service, quantity, unit,
                              cost_cents, result, error, ip, country, source_table, source_key)
  values (j.at, j.actor_id, j.visitor_id, coalesce(nullif(left(j.action, 80), ''), 'inconnu'), j.target_type, j.target_id, j.service,
          j.quantity, j.unit, j.cost_cents, j.result, j.error, j.ip, j.country, j.source_table, j.source_key)
  on conflict (source_table, source_key) do update
    set result = excluded.result, error = excluded.error, quantity = excluded.quantity
    where excluded.source_table = 'notification_outbox';
end
$function$;
revoke all on function private.journal_row(text, jsonb, boolean) from public, anon, authenticated, service_role;

create or replace function private.journal_feed()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  begin
    perform private.journal_row(tg_table_name, to_jsonb(new), true);
  exception when others then
    raise warning 'journal: % %', tg_table_name, sqlstate;
  end;
  return null;
end
$function$;
revoke all on function private.journal_feed() from public, anon, authenticated, service_role;

do $do$
declare t text;
begin
  foreach t in array array['activity_log','admin_logs','security_events','order_events','ledger_transactions','ai_log','ai_guard_events','client_errors'] loop
    execute format('create or replace trigger zz_journal after insert on public.%I for each row execute function private.journal_feed()', t);
    -- Reprise de ce qui existe déjà, sur 30 jours pour les visites et les erreurs.
    execute format('select private.journal_row(%L, to_jsonb(x), false) from public.%I x where x.created_at > now() - %L::interval order by x.created_at',
      t, t, case when t in ('activity_log','client_errors','ai_log','ai_guard_events') then '30 days' else '10 years' end);
  end loop;
  execute 'create or replace trigger zz_journal after insert or update of status on public.notification_outbox for each row execute function private.journal_feed()';
  perform private.journal_row('notification_outbox', to_jsonb(x), false) from public.notification_outbox x;
end
$do$;

-- Personne ne réécrit le journal : seul le ménage automatique peut retirer
-- une adresse IP ancienne ou une visite de plus de 30 jours.
create or replace function private.journal_protect()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  if current_setting('valex.journal_purge', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and old.source_table = 'notification_outbox'
     and (to_jsonb(new) - 'result' - 'error' - 'quantity') = (to_jsonb(old) - 'result' - 'error' - 'quantity') then
    return new;
  end if;
  raise exception 'Le journal ne peut pas être modifié.';
end
$function$;
create or replace trigger journal_protect before update or delete on private.journal
  for each row execute function private.journal_protect();

create or replace function private.journal_purge()
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  perform set_config('valex.journal_purge', 'on', true);
  update private.journal set ip = null
   where ip is not null
     and at < now() - case when service = 'sécurité' then interval '90 days' else interval '30 days' end;
  delete from private.journal where service in ('visite', 'site') and at < now() - interval '30 days';
  delete from private.journal where service = 'IA' and at < now() - interval '12 months';
end
$function$;
revoke all on function private.journal_purge() from public, anon, authenticated, service_role;
select cron.schedule('valex-journal-purge', '11 5 * * *', $$select private.journal_purge();$$);

create or replace function public.admin_journal(
  p_service text default null, p_result text default null, p_search text default null,
  p_actor uuid default null, p_before bigint default null, p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  q text := lower(nullif(btrim(left(coalesce(p_search, ''), 80)), ''));
begin
  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG avec double vérification.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc, x.id desc) from (
      select j.id, j.at, j.actor_id, j.visitor_id, j.action, j.target_type, j.target_id, j.service,
             j.quantity, j.unit, j.cost_cents, j.result, j.error, j.ip, j.country,
             nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') as actor_name
        from private.journal j
        left join public.profiles p on p.id = j.actor_id
       where (p_service is null or j.service = p_service)
         and (p_result is null or j.result = p_result)
         and (p_actor is null or j.actor_id = p_actor)
         and (p_before is null or (j.at, j.id) < (select c.at, c.id from private.journal c where c.id = p_before))
         and (q is null or strpos(lower(concat_ws(' ', j.action, j.target_id, j.error, j.ip, j.country,
               p.first_name, p.last_name, p.username)), q) > 0)
       order by j.at desc, j.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb),
    'services', (select coalesce(jsonb_object_agg(service, n), '{}'::jsonb) from (
      select service, count(*) n from private.journal where at > now() - interval '24 hours' group by service) s),
    'errors_24h', (select count(*) from private.journal where at > now() - interval '24 hours' and result in ('erreur', 'refusé')));
end
$function$;
revoke all on function public.admin_journal(text, text, text, uuid, bigint, integer) from public, anon;
grant execute on function public.admin_journal(text, text, text, uuid, bigint, integer) to authenticated;
