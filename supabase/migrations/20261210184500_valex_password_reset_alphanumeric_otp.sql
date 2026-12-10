-- VAlex: reset de mot de passe par code alphanumérique à usage unique.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.password_reset_rate_limits (
  email_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  last_requested_at timestamptz not null
);

create table if not exists private.password_reset_codes (
  id uuid primary key default gen_random_uuid(),
  email_hash text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_email text not null,
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  consumed_at timestamptz
);
create index if not exists password_reset_codes_user_created_idx
  on private.password_reset_codes(user_id, created_at desc);
create index if not exists password_reset_codes_expiry_idx
  on private.password_reset_codes(expires_at);

create table if not exists private.password_reset_sessions (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  used_at timestamptz
);

alter table private.password_reset_rate_limits enable row level security;
alter table private.password_reset_codes enable row level security;
alter table private.password_reset_sessions enable row level security;

revoke all on all tables in schema private from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema private to service_role;
alter default privileges in schema private revoke all on tables from public, anon, authenticated;

create or replace function public.valex_password_reset_issue(p_email text, p_code text)
returns table(accepted boolean, recipient_email text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_rate private.password_reset_rate_limits%rowtype;
  v_user_id uuid;
  v_recipient text;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]{2,}
    return query select false, null::text;
    return;
  end if;

  delete from private.password_reset_codes
   where expires_at <= pg_catalog.now() or consumed_at is not null;
  delete from private.password_reset_sessions
   where expires_at <= pg_catalog.now() or used_at is not null;
  delete from private.password_reset_rate_limits
   where window_started_at <= pg_catalog.now() - interval '30 days';

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if coalesce(p_reset_token, '') !~ '^[a-f0-9]{64}
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where coalesce(p_reset_token, '') ~ '^[a-f0-9]{64}
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 or coalesce(p_reset_token, '') !~ '^[a-f0-9]{64}
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 or coalesce(p_reset_token, '') !~ '^[a-f0-9]{64}
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     and token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 or coalesce(p_reset_token, '') !~ '^[a-f0-9]{64}
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 or coalesce(p_reset_token, '') !~ '^[a-f0-9]{64}
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';

     or coalesce(p_code, '') !~ '^[A-Z0-9]{6}
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
 then
    return query select false, null::text;
    return;
  end if;

  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  insert into private.password_reset_rate_limits(email_hash, window_started_at, request_count, last_requested_at)
  values (v_hash, pg_catalog.now(), 0, pg_catalog.now())
  on conflict (email_hash) do nothing;

  select * into v_rate
  from private.password_reset_rate_limits
  where email_hash = v_hash
  for update;

  if (v_rate.request_count > 0 and v_rate.last_requested_at > pg_catalog.now() - interval '60 seconds')
     or (v_rate.window_started_at > pg_catalog.now() - interval '1 hour' and v_rate.request_count >= 5) then
    return query select false, null::text;
    return;
  end if;

  if v_rate.window_started_at <= pg_catalog.now() - interval '1 hour' then
    update private.password_reset_rate_limits
      set window_started_at = pg_catalog.now(), request_count = 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  else
    update private.password_reset_rate_limits
      set request_count = request_count + 1, last_requested_at = pg_catalog.now()
      where email_hash = v_hash;
  end if;

  delete from private.password_reset_codes
   where email_hash = v_hash and (expires_at <= pg_catalog.now() or consumed_at is not null);

  select u.id, u.email into v_user_id, v_recipient
  from auth.users u
  where lower(u.email) = v_email
    and u.email_confirmed_at is not null
  limit 1;

  if v_user_id is null then
    return query select true, null::text;
    return;
  end if;

  delete from private.password_reset_codes where user_id = v_user_id and consumed_at is null;
  insert into private.password_reset_codes(email_hash, user_id, recipient_email, code_hash, expires_at)
  values (
    v_hash,
    v_user_id,
    v_recipient,
    extensions.crypt(p_code, extensions.gen_salt('bf', 12)),
    pg_catalog.now() + interval '10 minutes'
  );

  return query select true, v_recipient;
end;
$$;

create or replace function public.valex_password_reset_verify(p_email text, p_code text, p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_hash text;
  v_row private.password_reset_codes%rowtype;
begin
  v_email := lower(btrim(coalesce(p_email, '')));
  if v_email = '' or p_code !~ '^[A-Z0-9]{6}$' or length(coalesce(p_reset_token, '')) < 48 then
    return null;
  end if;
  v_hash := encode(extensions.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex');

  select * into v_row
  from private.password_reset_codes
  where email_hash = v_hash
    and consumed_at is null
    and expires_at > pg_catalog.now()
    and attempts < 5
  order by created_at desc
  limit 1
  for update;

  if not found then return null; end if;

  update private.password_reset_codes
     set attempts = attempts + 1
   where id = v_row.id;

  if extensions.crypt(p_code, v_row.code_hash) <> v_row.code_hash then
    if v_row.attempts + 1 >= 5 then
      update private.password_reset_codes set consumed_at = pg_catalog.now() where id = v_row.id;
    end if;
    return null;
  end if;

  update private.password_reset_codes
     set consumed_at = pg_catalog.now()
   where id = v_row.id;

  insert into private.password_reset_sessions(token_hash, user_id, expires_at)
  values (
    encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex'),
    v_row.user_id,
    pg_catalog.now() + interval '10 minutes'
  );

  return v_row.user_id;
end;
$$;

create or replace function public.valex_password_reset_claim(p_reset_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if length(coalesce(p_reset_token, '')) < 48 then return null; end if;
  update private.password_reset_sessions
     set claimed_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(p_reset_token, 'UTF8'), 'sha256'), 'hex')
     and used_at is null
     and claimed_at is null
     and expires_at > pg_catalog.now()
  returning user_id into v_user_id;
  return v_user_id;
end;
$$;

create or replace function public.valex_password_reset_finish(p_reset_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.password_reset_sessions
     set used_at = pg_catalog.now()
   where token_hash = encode(extensions.digest(convert_to(coalesce(p_reset_token, ''), 'UTF8'), 'sha256'), 'hex')
     and claimed_at is not null
     and used_at is null
     and expires_at > pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.valex_password_reset_issue(text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_verify(text, text, text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_claim(text) from public, anon, authenticated;
revoke all on function public.valex_password_reset_finish(text) from public, anon, authenticated;
grant execute on function public.valex_password_reset_issue(text, text) to service_role;
grant execute on function public.valex_password_reset_verify(text, text, text) to service_role;
grant execute on function public.valex_password_reset_claim(text) to service_role;
grant execute on function public.valex_password_reset_finish(text) to service_role;

comment on table private.password_reset_codes is 'Codes VAlex de récupération : hash bcrypt, expiration 10 min, 5 essais maximum. Accessible uniquement au service_role.';
comment on table private.password_reset_sessions is 'Jetons éphémères de changement de mot de passe, hashés et à usage unique.';
