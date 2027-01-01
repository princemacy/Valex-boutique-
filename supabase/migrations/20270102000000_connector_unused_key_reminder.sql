-- Rappel pour une clé ou une connexion du connecteur VAlex qui n'a pas servi depuis 90 jours.
-- Rien n'est coupé automatiquement : la personne garde ou révoque elle-même.
alter table private.product_api_keys add column if not exists kept_at timestamptz;
comment on column private.product_api_keys.kept_at is
  'Dernière fois où la personne a choisi « Garder ». Repousse le prochain rappel de 90 jours.';

create or replace function private.emit_unused_connector_reminders()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_count integer := 0;
begin
  insert into public.notifications (user_id, kind, title, body, data, dedupe_key)
  select
    q.owner_id,
    'security_connector_unused',
    'Gardez-vous cet accès au connecteur VAlex ?',
    'Votre accès « ' || q.nom || ' » ' ||
      case when q.last_used_at is null
        then 'n’a jamais servi depuis sa création, le ' || to_char(q.created_at at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '.'
        else 'n’a pas servi depuis le ' || to_char(q.last_used_at at time zone 'America/Port-au-Prince', 'DD/MM/YYYY') || '.'
      end ||
      ' Il fonctionne toujours et VAlex ne le coupera pas tout seul.' ||
      ' Ouvrez VAlex, puis choisissez « Garder » ou « Révoquer » à côté de cet accès.' ||
      ' Si vous ne le reconnaissez pas, révoquez-le.',
    jsonb_build_object('url', '/#/espace-partenaires/' || case when q.proprietaire then 'gestion/api' else 'api' end, 'key_id', q.id),
    'connector-unused:' || q.id::text || ':' || extract(epoch from q.repere)::bigint::text
  from (
    select k.id, k.owner_id, k.created_at, k.last_used_at,
      case when k.auth_type = 'oauth' then coalesce(nullif(trim(k.oauth_client_name), ''), k.label) else k.label end as nom,
      greatest(k.created_at, k.last_used_at, k.kept_at) as repere,
      exists (select 1 from public.shops s where s.owner_id = k.owner_id) as proprietaire
    from private.product_api_keys k
    where k.revoked_at is null
      and (k.expires_at is null or k.expires_at > now())
  ) q
  where q.repere <= now() - interval '90 days'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function private.emit_unused_connector_reminders() from public, anon, authenticated;

-- « Garder » : seulement pour son propre accès, encore actif.
create or replace function public.valex_connector_key_keep(p_key_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Connectez-vous.' using errcode = '42501';
  end if;
  update private.product_api_keys
  set kept_at = now()
  where id = p_key_id and owner_id = v_me and revoked_at is null;
  return found;
end;
$function$;
revoke all on function public.valex_connector_key_keep(uuid) from public, anon;
grant execute on function public.valex_connector_key_keep(uuid) to authenticated;

create or replace function public.valex_product_api_key_list(p_owner_id uuid)
returns jsonb
language sql
security definer
set search_path to 'pg_catalog', 'private'
as $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',k.id,
    'label',k.label,
    'key_prefix',k.key_prefix,
    'auth_type',k.auth_type,
    'oauth_client_name',k.oauth_client_name,
    'scopes',k.scopes,
    'rate_limit_per_minute',k.rate_limit_per_minute,
    'created_at',k.created_at,
    'expires_at',k.expires_at,
    'revoked_at',k.revoked_at,
    'last_used_at',k.last_used_at,
    'kept_at',k.kept_at
  ) ORDER BY k.created_at DESC),'[]'::jsonb)
  FROM private.product_api_keys k
  WHERE k.owner_id=p_owner_id;
$function$;
revoke all on function public.valex_product_api_key_list(uuid) from public, anon, authenticated;
grant execute on function public.valex_product_api_key_list(uuid) to service_role;

-- Chaque jour à 8 h 43, heure d'Haïti (hiver), hors des minutes déjà chargées.
select cron.schedule('valex-connector-unused-reminder', '43 13 * * *',
  'select private.emit_unused_connector_reminders();');
