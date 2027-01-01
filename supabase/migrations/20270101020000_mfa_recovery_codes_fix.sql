-- Accès de secours du QG.
-- Défaut : mfa_recovery_generate enregistrait l'empreinte du code AVEC son tiret,
-- mfa_recovery_consume la cherchait SANS tiret. Aucun code ne pouvait marcher.
-- De plus, un code accepté ne libérait pas l'ancien téléphone : impossible
-- d'en enregistrer un nouveau. Aucun code n'existait avant cette correction.

create or replace function public.mfa_recovery_generate()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  me uuid;
  v_codes jsonb := '[]'::jsonb;
  v_raw text;
begin
  me := public.require_role(
    array['admin', 'owner', 'secretary', 'moderator', 'developer'], true);
  perform pg_advisory_xact_lock(hashtextextended('mfa_recovery:' || me::text, 0));

  delete from public.mfa_recovery_codes where user_id = me and used_at is null;

  for i in 1..10 loop
    v_raw := upper(encode(extensions.gen_random_bytes(5), 'hex'));
    insert into public.mfa_recovery_codes(user_id, code_hash)
    values (me, encode(extensions.digest(v_raw, 'sha256'), 'hex'));
    v_codes := v_codes || jsonb_build_array(substr(v_raw, 1, 5) || '-' || substr(v_raw, 6, 5));
  end loop;

  perform public.log_security_event(
    'mfa_recovery_generated', 'warning', 'profile', me::text, jsonb_build_object('count', 10));
  perform public.notify_user(me, 'security_recovery', 'Nouveaux codes de secours du QG',
    'Dix codes de secours viennent d’être créés. Les anciens ne marchent plus. Si ce n’est pas vous, changez votre mot de passe tout de suite.',
    'mfa-recovery-generated:' || gen_random_uuid()::text, '{}'::jsonb);

  return jsonb_build_object('codes', v_codes, 'generated_at', now(),
    'warning', 'Ces codes s’affichent une seule fois.');
end
$function$;

create or replace function public.mfa_recovery_consume(p_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  me uuid;
  v_norm text;
  v_id uuid;
  v_fails int;
  v_remaining int;
  v_session text := auth.jwt()->>'session_id';
begin
  me := public.require_role(
    array['admin', 'owner', 'secretary', 'moderator', 'developer'], false);
  -- Un seul essai à la fois : la limite ne peut pas être contournée en parallèle.
  perform pg_advisory_xact_lock(hashtextextended('mfa_recovery:' || me::text, 0));

  select count(*) into v_fails from public.security_events
   where actor_id = me and event_type = 'mfa_recovery_failed'
     and created_at > now() - interval '15 minutes';
  if v_fails >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many_attempts', 'retry_after_seconds', 900);
  end if;

  v_norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  select id into v_id from public.mfa_recovery_codes
   where user_id = me and used_at is null
     and code_hash = encode(extensions.digest(v_norm, 'sha256'), 'hex')
   for update;

  if v_id is null then
    perform public.log_security_event('mfa_recovery_failed', 'warning', 'profile', me::text,
      jsonb_build_object('reason', case when length(v_norm) <> 10 then 'format' else 'unknown_or_used' end));
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  update public.mfa_recovery_codes set used_at = now() where id = v_id;

  -- L'ancien téléphone n'ouvre plus rien, et les autres connexions sont fermées.
  delete from auth.mfa_factors where user_id = me;
  delete from auth.sessions where user_id = me and id::text is distinct from v_session;

  select count(*) into v_remaining from public.mfa_recovery_codes
   where user_id = me and used_at is null;
  perform public.log_security_event('mfa_recovery_used', 'critical', 'profile', me::text,
    jsonb_build_object('remaining', v_remaining));
  perform public.notify_user(me, 'security_recovery', 'Un code de secours a ouvert le QG',
    'L’ancien téléphone a été retiré et un nouveau peut être enregistré. Si ce n’est pas vous, changez votre mot de passe tout de suite.',
    'mfa-recovery-used:' || v_id::text, '{}'::jsonb);

  return jsonb_build_object('ok', true, 'remaining', v_remaining, 'next_step', 'enroll_new_phone');
end
$function$;

revoke all on function public.mfa_recovery_generate() from public, anon;
revoke all on function public.mfa_recovery_consume(text) from public, anon;
grant execute on function public.mfa_recovery_generate() to authenticated;
grant execute on function public.mfa_recovery_consume(text) to authenticated;
