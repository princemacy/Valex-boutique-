-- Lot 2 : sécurité de l'argent.
-- A) Clé de réception : le compteur d'essais était annulé avec l'erreur, donc
--    un vendeur pouvait essayer tous les codes. Les essais faux sont maintenant
--    enregistrés : 5 par heure et 15 par jour pour une commande.
-- B) Retrait et transfert : une preuve (mot de passe ou code de retrait) est
--    exigée par la base elle-même, pour un seul montant, pendant 2 minutes.

create table if not exists private.receipt_code_attempts (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid,
  at timestamptz not null default now()
);
create index if not exists receipt_code_attempts_order_idx on private.receipt_code_attempts(order_id, at);
alter table private.receipt_code_attempts enable row level security;
revoke all on private.receipt_code_attempts from public, anon, authenticated;

do $patch$
declare d text; n text;
begin
  select pg_get_functiondef('public.order_action(uuid,text,text,text)'::regprocedure) into d;
  if position('receipt_code_attempts' in d) > 0 then return; end if;
  n := replace(d,
    $a$    PERFORM private.take_limit('order_receipt:' || p_order::text, 5, interval '10 minutes');
$a$,
    $b$    IF (SELECT count(*) FILTER (WHERE at > now() - interval '1 hour') >= 5 OR count(*) >= 15
          FROM private.receipt_code_attempts
         WHERE order_id = o.id AND at > now() - interval '24 hours') THEN
      PERFORM set_config('response.status', '429', true);
      RETURN 'code_bloque';
    END IF;
$b$);
  if n = d then raise exception 'limite de la clé introuvable'; end if;
  d := n;
  n := replace(d,
    $a$      RAISE EXCEPTION 'Code de réception incorrect. Demandez-le au client.';
$a$,
    $b$      -- Pas d'exception ici : elle effacerait l'essai enregistré.
      INSERT INTO private.receipt_code_attempts(order_id, user_id) VALUES (o.id, me);
      IF (SELECT count(*) FROM private.receipt_code_attempts
           WHERE order_id = o.id AND at > now() - interval '1 hour') = 5 THEN
        PERFORM public.log_security_event('receipt_code_blocked', 'warning', 'order', o.id::text, '{}'::jsonb);
        PERFORM public.notify_user(o.buyer_id, 'order_code_alert', 'Codes faux sur votre commande',
          'Cinq mauvais codes ont été essayés pour la commande ' || o.number || '. Ne donnez votre code que lorsque vous avez le produit en main.',
          'receipt-code-alert:' || o.id::text || ':' || to_char(now(), 'YYYYMMDDHH24'),
          jsonb_build_object('order_id', o.id));
      END IF;
      PERFORM set_config('response.status', '400', true);
      RETURN 'code_incorrect';
$b$);
  if n = d then raise exception 'contrôle de la clé introuvable'; end if;
  execute n;
end
$patch$;

create table if not exists private.wallet_pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
create table if not exists private.wallet_proof_failures (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists wallet_proof_failures_user_idx on private.wallet_proof_failures(user_id, at);
create table if not exists private.wallet_proofs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('withdrawal', 'transfer')),
  amount_cents bigint not null check (amount_cents > 0),
  target text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 minutes',
  used_at timestamptz
);
create index if not exists wallet_proofs_user_idx on private.wallet_proofs(user_id, created_at desc);
alter table private.wallet_pins enable row level security;
alter table private.wallet_proof_failures enable row level security;
alter table private.wallet_proofs enable row level security;
revoke all on private.wallet_pins, private.wallet_proof_failures, private.wallet_proofs from public, anon, authenticated;

-- Le secret n'est jamais enregistré, ni dans un journal, ni dans une erreur.
-- Réponses : 'ok', 'wrong', 'locked'.
create or replace function private.wallet_secret_check(p_user uuid, p_secret text)
returns text
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  v_password text;
  v_pin text;
  v_fails int;
begin
  perform pg_advisory_xact_lock(hashtextextended('wallet_proof:' || p_user::text, 0));
  select count(*) into v_fails from private.wallet_proof_failures
   where user_id = p_user and at > now() - interval '15 minutes';
  if v_fails >= 5 then return 'locked'; end if;

  select nullif(encrypted_password, '') into v_password from auth.users where id = p_user;
  select pin_hash into v_pin from private.wallet_pins where user_id = p_user;
  if coalesce(p_secret, '') <> '' and length(p_secret) <= 200 and (
       (v_pin is not null and p_secret ~ '^[0-9]{6}$' and extensions.crypt(p_secret, v_pin) = v_pin)
    or (v_password like '$2%' and extensions.crypt(p_secret, v_password) = v_password)) then
    delete from private.wallet_proof_failures where user_id = p_user;
    return 'ok';
  end if;

  insert into private.wallet_proof_failures(user_id) values (p_user);
  if v_fails = 4 then
    perform public.notify_user(p_user, 'security_wallet', 'Essais faux sur votre portefeuille',
      'Cinq mauvais codes ou mots de passe ont été essayés pour faire sortir de l’argent. Les retraits et transferts sont bloqués 15 minutes. Si ce n’est pas vous, changez votre mot de passe.',
      'wallet-proof-locked:' || p_user::text || ':' || to_char(now(), 'YYYYMMDDHH24MI'), '{}'::jsonb);
  end if;
  return 'wrong';
end
$function$;
revoke all on function private.wallet_secret_check(uuid, text) from public, anon, authenticated;

create or replace function public.wallet_security_status()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select jsonb_build_object(
    'has_password', exists(select 1 from auth.users where id = auth.uid() and encrypted_password like '$2%'),
    'has_pin', exists(select 1 from private.wallet_pins where user_id = auth.uid()));
$function$;

create or replace function public.wallet_pin_set(p_pin text, p_secret text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  me uuid := auth.uid();
  v_status jsonb := public.wallet_security_status();
  v_check text;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' or p_pin ~ '^([0-9])\1{5}$'
     or position(p_pin in '01234567890') > 0 or position(p_pin in '09876543210') > 0 then
    return jsonb_build_object('ok', false, 'error', 'weak');
  end if;

  if (v_status->>'has_password')::boolean or (v_status->>'has_pin')::boolean then
    v_check := private.wallet_secret_check(me, p_secret);
    if v_check <> 'ok' then return jsonb_build_object('ok', false, 'error', v_check); end if;
  elsif not exists (
    -- Compte Google sans mot de passe : il faut une connexion toute récente.
    select 1 from auth.sessions
     where user_id = me and id::text = auth.jwt()->>'session_id'
       and created_at > now() - interval '15 minutes') then
    return jsonb_build_object('ok', false, 'error', 'login_again');
  end if;

  insert into private.wallet_pins(user_id, pin_hash)
  values (me, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  perform public.notify_user(me, 'security_wallet', 'Code de retrait enregistré',
    'Un code de retrait vient d’être créé ou changé. Si ce n’est pas vous, contactez VAlex tout de suite.',
    'wallet-pin-set:' || gen_random_uuid()::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end
$function$;

create or replace function public.wallet_proof_create(
  p_secret text, p_action text, p_amount_cents bigint, p_target text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  me uuid := auth.uid();
  v_check text;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  if p_action not in ('withdrawal', 'transfer') or coalesce(p_amount_cents, 0) <= 0
     or length(coalesce(p_target, '')) > 120 then
    raise exception 'Demande de confirmation invalide.';
  end if;
  v_check := private.wallet_secret_check(me, p_secret);
  if v_check <> 'ok' then return jsonb_build_object('ok', false, 'error', v_check); end if;
  -- Une seule preuve utilisable à la fois.
  update private.wallet_proofs set expires_at = now()
   where user_id = me and used_at is null and expires_at > now();
  insert into private.wallet_proofs(user_id, action, amount_cents, target)
  values (me, p_action, p_amount_cents, nullif(lower(btrim(coalesce(p_target, ''), ' @')), ''));
  return jsonb_build_object('ok', true, 'seconds', 120);
end
$function$;

revoke all on function public.wallet_security_status() from public, anon;
revoke all on function public.wallet_pin_set(text, text) from public, anon;
revoke all on function public.wallet_proof_create(text, text, bigint, text) from public, anon;
grant execute on function public.wallet_security_status() to authenticated;
grant execute on function public.wallet_pin_set(text, text) to authenticated;
grant execute on function public.wallet_proof_create(text, text, bigint, text) to authenticated;

create or replace function private.require_wallet_proof()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  r jsonb := to_jsonb(new);
  v_action text := tg_argv[0];
  v_user uuid := (r->>tg_argv[1])::uuid;
  v_amount bigint := (r->>tg_argv[2])::bigint;
  v_id uuid;
  v_target text;
begin
  select id, target into v_id, v_target from private.wallet_proofs
   where user_id = v_user and action = v_action and amount_cents = v_amount
     and used_at is null and expires_at > now()
   order by created_at desc limit 1 for update;
  if v_id is null then
    raise exception 'Confirmez avec votre mot de passe ou votre code de retrait. Mettez la page à jour si rien ne vous est demandé.';
  end if;
  if v_action = 'transfer' and not exists (
    select 1 from public.profiles
     where id = (r->>'recipient_id')::uuid
       and (lower(username) = v_target
            or valex_number = regexp_replace(coalesce(v_target, ''), '^\+\(487\)\s*', ''))) then
    raise exception 'La confirmation concerne une autre personne. Recommencez.';
  end if;
  if v_action = 'withdrawal' and v_amount > 500000 and exists (
    select 1 from private.wallet_pins
     where user_id = v_user and updated_at > now() - interval '24 hours') then
    raise exception 'Votre code de retrait est nouveau. Pendant 24 heures, un retrait est limité à 5 000 GDS.';
  end if;
  update private.wallet_proofs set used_at = now() where id = v_id;
  return new;
end
$function$;
revoke all on function private.require_wallet_proof() from public, anon, authenticated;

drop trigger if exists require_wallet_proof on public.buyer_wallet_withdrawals;
create trigger require_wallet_proof before insert on public.buyer_wallet_withdrawals
  for each row execute function private.require_wallet_proof('withdrawal', 'user_id', 'amount_cents');
drop trigger if exists require_wallet_proof on public.withdrawal_requests;
create trigger require_wallet_proof before insert on public.withdrawal_requests
  for each row execute function private.require_wallet_proof('withdrawal', 'user_id', 'amount_cents');
drop trigger if exists require_wallet_proof on public.buyer_wallet_transfers;
create trigger require_wallet_proof before insert on public.buyer_wallet_transfers
  for each row execute function private.require_wallet_proof('transfer', 'sender_id', 'gross_cents');

-- Ménage quotidien des preuves et des essais anciens.
select cron.schedule('valex-wallet-proof-purge', '23 5 * * *', $$
  delete from private.wallet_proofs where created_at < now() - interval '30 days';
  delete from private.wallet_proof_failures where at < now() - interval '30 days';
  delete from private.receipt_code_attempts where at < now() - interval '90 days';$$);
