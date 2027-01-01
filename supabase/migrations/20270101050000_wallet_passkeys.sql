-- Lot 2 : confirmer un retrait ou un transfert avec le visage ou l'empreinte.
-- La signature du téléphone est vérifiée par la fonction valex-passkey ; ces
-- fonctions sont réservées au serveur. Le téléphone ne donne jamais l'image.
create table if not exists private.wallet_passkeys (
  id text primary key check (length(id) between 10 and 1400),
  user_id uuid not null references auth.users(id) on delete cascade,
  public_key text not null check (length(public_key) <= 2000),
  alg integer not null check (alg in (-7, -257)),
  sign_count bigint not null default 0,
  label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists wallet_passkeys_user_idx on private.wallet_passkeys(user_id);
-- Un seul défi en cours par personne et par usage : il sert une fois.
create table if not exists private.wallet_passkey_challenges (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('register', 'proof')),
  challenge text not null,
  action text, amount_cents bigint, target text,
  expires_at timestamptz not null default now() + interval '2 minutes',
  primary key (user_id, kind)
);
alter table private.wallet_passkeys enable row level security;
alter table private.wallet_passkey_challenges enable row level security;
revoke all on private.wallet_passkeys, private.wallet_passkey_challenges from public, anon, authenticated;

create or replace function public.passkey_begin_register(p_user uuid, p_secret text, p_challenge text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare v text;
begin
  v := private.wallet_secret_check(p_user, p_secret);
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  if (select count(*) from private.wallet_passkeys where user_id = p_user) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into private.wallet_passkey_challenges(user_id, kind, challenge) values (p_user, 'register', p_challenge)
  on conflict (user_id, kind) do update set challenge = excluded.challenge, expires_at = excluded.expires_at;
  return jsonb_build_object('ok', true,
    'name', coalesce((select nullif(btrim(coalesce(username, first_name)), '') from public.profiles where id = p_user), 'VAlex'),
    'credentials', coalesce((select jsonb_agg(id) from private.wallet_passkeys where user_id = p_user), '[]'::jsonb));
end $function$;

create or replace function public.passkey_take_challenge(p_user uuid, p_kind text)
returns jsonb language sql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
  with c as (delete from private.wallet_passkey_challenges where user_id = p_user and kind = p_kind returning *)
  select to_jsonb(c) - 'user_id' from c where expires_at > now();
$function$;

create or replace function public.passkey_store(p_user uuid, p_id text, p_key text, p_alg integer, p_count bigint, p_label text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  insert into private.wallet_passkeys(id, user_id, public_key, alg, sign_count, label)
  values (p_id, p_user, p_key, p_alg, p_count, nullif(btrim(left(p_label, 60)), '')) on conflict (id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'exists'); end if;
  perform public.notify_user(p_user, 'security_wallet', 'Visage ou empreinte activé',
    'Un téléphone peut maintenant confirmer vos retraits avec le visage ou l’empreinte. Si ce n’est pas vous, contactez VAlex tout de suite.',
    'wallet-passkey:' || md5(p_id), '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.passkey_begin_proof(p_user uuid, p_challenge text, p_action text, p_amount_cents bigint, p_target text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare v jsonb;
begin
  if p_action is null or p_action not in ('withdrawal', 'transfer') or coalesce(p_amount_cents, 0) <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select jsonb_agg(id) into v from private.wallet_passkeys where user_id = p_user;
  if v is null then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  insert into private.wallet_passkey_challenges(user_id, kind, challenge, action, amount_cents, target)
  values (p_user, 'proof', p_challenge, p_action, p_amount_cents, p_target)
  on conflict (user_id, kind) do update set challenge = excluded.challenge, action = excluded.action,
    amount_cents = excluded.amount_cents, target = excluded.target, expires_at = excluded.expires_at;
  return jsonb_build_object('ok', true, 'credentials', v);
end $function$;

create or replace function public.passkey_get(p_user uuid, p_id text)
returns jsonb language sql stable security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select jsonb_build_object('public_key', public_key, 'alg', alg, 'sign_count', sign_count)
    from private.wallet_passkeys where id = p_id and user_id = p_user;
$function$;

create or replace function public.passkey_grant_proof(p_user uuid, p_id text, p_count bigint, p_action text, p_amount_cents bigint, p_target text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  update private.wallet_passkeys set sign_count = p_count, last_used_at = now()
   where id = p_id and user_id = p_user and (p_count = 0 or p_count > sign_count);
  if not found then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  update private.wallet_proofs set expires_at = now() where user_id = p_user and used_at is null and expires_at > now();
  insert into private.wallet_proofs(user_id, action, amount_cents, target)
  values (p_user, p_action, p_amount_cents, nullif(lower(btrim(coalesce(p_target, ''), ' @')), ''));
  return jsonb_build_object('ok', true, 'seconds', 120);
end $function$;

do $do$
declare f text;
begin
  foreach f in array array['passkey_begin_register(uuid,text,text)','passkey_take_challenge(uuid,text)','passkey_store(uuid,text,text,integer,bigint,text)',
    'passkey_begin_proof(uuid,text,text,bigint,text)','passkey_get(uuid,text)','passkey_grant_proof(uuid,text,bigint,text,bigint,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $do$;

-- Retirer tous les téléphones : demande aussi la preuve.
create or replace function public.wallet_passkeys_remove(p_secret text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare me uuid := auth.uid(); v text;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  v := private.wallet_secret_check(me, p_secret);
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  delete from private.wallet_passkeys where user_id = me;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.wallet_passkeys_remove(text) from public, anon;
grant execute on function public.wallet_passkeys_remove(text) to authenticated;

create or replace function public.wallet_security_status()
returns jsonb language sql stable security definer set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select jsonb_build_object(
    'has_password', exists(select 1 from auth.users where id = auth.uid() and encrypted_password like '$2%'),
    'has_pin', exists(select 1 from private.wallet_pins where user_id = auth.uid()),
    'passkeys', (select count(*) from private.wallet_passkeys where user_id = auth.uid()));
$function$;
