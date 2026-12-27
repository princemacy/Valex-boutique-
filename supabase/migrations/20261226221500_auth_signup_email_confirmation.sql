create schema if not exists private;

create table if not exists private.signup_confirmation_rate_limits (
  rate_key text primary key,
  window_started_at timestamptz not null default pg_catalog.now(),
  request_count integer not null default 0 check (request_count >= 0),
  last_requested_at timestamptz not null default pg_catalog.now()
);

create table if not exists private.signup_confirmation_codes (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_email text not null,
  code_hash text not null,
  created_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz
);

create index if not exists signup_confirmation_codes_email_created_idx
  on private.signup_confirmation_codes (email_hash, created_at desc)
  where consumed_at is null;

create index if not exists signup_confirmation_codes_user_idx
  on private.signup_confirmation_codes (user_id, created_at desc);

alter table private.signup_confirmation_rate_limits enable row level security;
alter table private.signup_confirmation_codes enable row level security;

revoke all on private.signup_confirmation_rate_limits from public, anon, authenticated;
revoke all on private.signup_confirmation_codes from public, anon, authenticated;
grant usage on schema private to service_role;

create or replace function public.valex_signup_confirmation_reserve(
  p_email text,
  p_client_ip text default null
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text;
  v_email_key text;
  v_ip_key text;
  v_key text;
  v_rate private.signup_confirmation_rate_limits%rowtype;
  v_max_requests integer;
  v_min_interval interval;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = ''
     or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$' then
    return false;
  end if;

  v_email_key := 'email:' || encode(
    extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'),
    'hex'
  );

  if nullif(btrim(coalesce(p_client_ip, '')), '') is not null
     and length(p_client_ip) <= 100 then
    v_ip_key := 'ip:' || encode(
      extensions.digest(convert_to(btrim(p_client_ip), 'UTF8'), 'sha256'),
      'hex'
    );
  else
    v_ip_key := null;
  end if;

  delete from private.signup_confirmation_rate_limits
   where window_started_at <= pg_catalog.now() - interval '30 days';

  for v_key in
    select k
      from unnest(array[v_email_key, v_ip_key]) as keys(k)
     where k is not null
     order by k
  loop
    insert into private.signup_confirmation_rate_limits (
      rate_key, window_started_at, request_count, last_requested_at
    )
    values (v_key, pg_catalog.now(), 0, pg_catalog.now())
    on conflict (rate_key) do nothing;

    select * into v_rate
      from private.signup_confirmation_rate_limits
     where rate_key = v_key
     for update;

    if left(v_key, 6) = 'email:' then
      v_max_requests := 5;
      v_min_interval := interval '60 seconds';
    else
      v_max_requests := 30;
      v_min_interval := interval '2 seconds';
    end if;

    if (v_rate.request_count > 0
        and v_rate.last_requested_at > pg_catalog.now() - v_min_interval)
       or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour'
           and v_rate.request_count >= v_max_requests) then
      return false;
    end if;

    if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
      update private.signup_confirmation_rate_limits
         set window_started_at = pg_catalog.now(),
             request_count = 1,
             last_requested_at = pg_catalog.now()
       where rate_key = v_key;
    else
      update private.signup_confirmation_rate_limits
         set request_count = request_count + 1,
             last_requested_at = pg_catalog.now()
       where rate_key = v_key;
    end if;
  end loop;

  return true;
end;
$function$;

create or replace function public.valex_signup_confirmation_store(
  p_email text,
  p_password text,
  p_code text
)
returns table(recipient_email text, user_id uuid)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text;
  v_email_hash text;
  v_user auth.users%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = ''
     or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$'
     or coalesce(p_password, '') !~ '^.{8,128}$'
     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}$' then
    return;
  end if;

  select u.* into v_user
    from auth.users u
   where lower(u.email) = v_email
     and u.email_confirmed_at is null
     and u.encrypted_password is not null
   order by u.created_at desc
   limit 1
   for update;

  if not found
     or extensions.crypt(p_password, v_user.encrypted_password) <> v_user.encrypted_password then
    return;
  end if;

  v_email_hash := encode(
    extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'),
    'hex'
  );

  delete from private.signup_confirmation_codes
   where expires_at <= pg_catalog.now() or consumed_at is not null;

  delete from private.signup_confirmation_codes
   where user_id = v_user.id and consumed_at is null;

  insert into private.signup_confirmation_codes (
    email_hash, user_id, recipient_email, code_hash, expires_at
  )
  values (
    v_email_hash,
    v_user.id,
    v_user.email::text,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select v_user.email::text, v_user.id;
end;
$function$;

create or replace function public.valex_signup_confirmation_verify(
  p_email text,
  p_code text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text;
  v_email_hash text;
  v_row private.signup_confirmation_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = ''
     or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}$'
     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}$' then
    return null;
  end if;

  v_email_hash := encode(
    extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'),
    'hex'
  );

  select * into v_row
    from private.signup_confirmation_codes
   where email_hash = v_email_hash
     and consumed_at is null
     and expires_at > pg_catalog.now()
     and attempts < 5
   order by created_at desc
   limit 1
   for update;

  if not found then
    return null;
  end if;

  if extensions.crypt(upper(btrim(p_code)), v_row.code_hash) <> v_row.code_hash then
    update private.signup_confirmation_codes
       set attempts = attempts + 1,
           consumed_at = case when attempts + 1 >= 5 then pg_catalog.now() else null end
     where id = v_row.id;
    return null;
  end if;

  if not exists (
    select 1 from auth.users u
     where u.id = v_row.user_id
       and u.email_confirmed_at is null
  ) then
    update private.signup_confirmation_codes
       set consumed_at = pg_catalog.now()
     where id = v_row.id;
    return null;
  end if;

  update private.signup_confirmation_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  return v_row.user_id;
end;
$function$;

revoke all on function public.valex_signup_confirmation_reserve(text, text) from public, anon, authenticated;
revoke all on function public.valex_signup_confirmation_store(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_signup_confirmation_verify(text, text) from public, anon, authenticated;

grant execute on function public.valex_signup_confirmation_reserve(text, text) to service_role;
grant execute on function public.valex_signup_confirmation_store(text, text, text) to service_role;
grant execute on function public.valex_signup_confirmation_verify(text, text) to service_role;
