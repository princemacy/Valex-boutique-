create sequence if not exists public.product_public_code_seq as bigint minvalue 1000000000 maxvalue 9999999999 start with 1000000000 no cycle;
alter table public.products add column if not exists public_code text;
update public.products set public_code=lpad(nextval('public.product_public_code_seq')::text,10,'0') where public_code is null;
alter table public.products alter column public_code set not null;
create unique index if not exists products_public_code_uidx on public.products(public_code);
alter table public.products drop constraint if exists products_public_code_format_check;
alter table public.products add constraint products_public_code_format_check check(public_code ~ '^[0-9]{10}$');
create or replace function private.assign_product_public_code() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
begin
 if tg_op='INSERT' then
  if new.public_code is not null then raise exception 'Le code public du produit est généré automatiquement.' using errcode='22023'; end if;
  new.public_code:=lpad(nextval('public.product_public_code_seq')::text,10,'0'); return new;
 end if;
 if new.public_code is distinct from old.public_code then raise exception 'Le code public d’un produit est permanent et ne peut pas être modifié.' using errcode='22023'; end if;
 return new;
end $$;
drop trigger if exists products_assign_public_code on public.products;
create trigger products_assign_public_code before insert or update of public_code on public.products for each row execute function private.assign_product_public_code();
create table if not exists private.product_api_keys(id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,label text not null check(char_length(label) between 2 and 64),key_prefix text not null,key_hash text not null unique,scopes text[] not null default array['products:read:public','mcp:products:read']::text[],rate_limit_per_minute integer not null default 60 check(rate_limit_per_minute between 10 and 120),created_at timestamptz not null default now(),expires_at timestamptz,revoked_at timestamptz,last_used_at timestamptz,constraint product_api_keys_scopes_check check(scopes <@ array['products:read:public','mcp:products:read']::text[]));
create index if not exists product_api_keys_owner_created_idx on private.product_api_keys(owner_id,created_at desc);
create index if not exists product_api_keys_prefix_idx on private.product_api_keys(key_prefix);
create table if not exists private.product_api_rate_windows(api_key_id uuid not null references private.product_api_keys(id) on delete cascade,window_start timestamptz not null,request_count integer not null default 0,primary key(api_key_id,window_start));
create table if not exists private.product_api_usage(id bigint generated always as identity primary key,api_key_id uuid references private.product_api_keys(id) on delete set null,owner_id uuid references auth.users(id) on delete set null,product_code text,endpoint text not null,http_status integer not null,created_at timestamptz not null default now());
create index if not exists product_api_usage_created_idx on private.product_api_usage(created_at desc);
create index if not exists product_api_usage_owner_idx on private.product_api_usage(owner_id,created_at desc);
create or replace function private.valex_product_api_consume_rate_limit(p_api_key_id uuid,p_limit integer default 60) returns boolean language plpgsql security definer set search_path=pg_catalog,private as $$
declare v_window timestamptz:=date_trunc('minute',now());v_count integer;
begin if p_limit<1 or p_limit>120 then raise exception 'Invalid rate limit' using errcode='22023';end if;
insert into private.product_api_rate_windows(api_key_id,window_start,request_count) values(p_api_key_id,v_window,1) on conflict(api_key_id,window_start) do update set request_count=private.product_api_rate_windows.request_count+1 returning request_count into v_count;return v_count<=p_limit;end $$;
revoke all on private.product_api_keys,private.product_api_rate_windows,private.product_api_usage from public,anon,authenticated;
revoke all on function private.valex_product_api_consume_rate_limit(uuid,integer) from public,anon,authenticated;
grant all on private.product_api_keys,private.product_api_rate_windows,private.product_api_usage to service_role;
grant execute on function private.valex_product_api_consume_rate_limit(uuid,integer) to service_role;
revoke all on sequence public.product_public_code_seq from public,anon,authenticated;
grant usage,select on sequence public.product_public_code_seq to service_role;
comment on column public.products.public_code is 'Identifiant public VAlex de dix chiffres, généré automatiquement et immuable. Ne constitue pas un secret ni une autorisation.';
