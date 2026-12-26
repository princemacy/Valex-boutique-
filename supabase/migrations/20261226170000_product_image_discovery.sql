-- VAlex product-image discovery: durable Haitian naming, provider cache and rate limits.
-- All tables are service-role only. Client requests go through the authenticated Edge Function.

create table if not exists public.product_image_concepts (
  id uuid primary key default gen_random_uuid(),
  concept_key text not null unique check (concept_key ~ '^[a-f0-9]{64}$'),
  product_type text not null,
  brand text,
  model text,
  canonical_term text not null,
  canonical_normalized text not null,
  aliases text[] not null default '{}',
  status text not null default 'provisional'
    check (status in ('provisional','verified','needs_review')),
  visual_confidence text not null default 'medium'
    check (visual_confidence in ('high','medium','low')),
  votes_count integer not null default 0 check (votes_count >= 0),
  shops_count integer not null default 0 check (shops_count >= 0),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists product_image_concepts_status_idx
  on public.product_image_concepts(status, updated_at desc);

create table if not exists public.product_image_term_votes (
  id uuid primary key default gen_random_uuid(),
  concept_id uuid not null references public.product_image_concepts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  shop_id uuid references public.shops(id) on delete set null,
  selected_term text not null check (char_length(btrim(selected_term)) between 2 and 120),
  normalized_term text not null check (char_length(normalized_term) between 2 and 120),
  other_names text[] not null default '{}',
  answered_at timestamptz not null default now(),
  constraint product_image_term_votes_one_per_user unique (concept_id, user_id)
);

create index if not exists product_image_term_votes_concept_idx
  on public.product_image_term_votes(concept_id, answered_at desc);

create table if not exists public.product_image_search_cache (
  cache_key text primary key check (cache_key ~ '^[a-f0-9]{64}$'),
  provider text not null check (provider in ('pixabay','google_images')),
  response jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists product_image_search_cache_expiry_idx
  on public.product_image_search_cache(expires_at);

create table if not exists public.product_image_discovery_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null default current_date,
  requests integer not null default 0 check (requests >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_day)
);

create table if not exists public.product_image_provider_usage (
  provider text primary key check (provider in ('pixabay','google_images','gemini_vision')),
  window_started_at timestamptz not null default now(),
  requests integer not null default 0 check (requests >= 0),
  updated_at timestamptz not null default now()
);

alter table public.product_image_concepts enable row level security;
alter table public.product_image_term_votes enable row level security;
alter table public.product_image_search_cache enable row level security;
alter table public.product_image_discovery_usage enable row level security;
alter table public.product_image_provider_usage enable row level security;

revoke all on public.product_image_concepts from public, anon, authenticated;
revoke all on public.product_image_term_votes from public, anon, authenticated;
revoke all on public.product_image_search_cache from public, anon, authenticated;
revoke all on public.product_image_discovery_usage from public, anon, authenticated;
revoke all on public.product_image_provider_usage from public, anon, authenticated;

grant all on public.product_image_concepts to service_role;
grant all on public.product_image_term_votes to service_role;
grant all on public.product_image_search_cache to service_role;
grant all on public.product_image_discovery_usage to service_role;
grant all on public.product_image_provider_usage to service_role;

create or replace function public.reserve_product_image_provider_request(
  p_provider text,
  p_limit integer default 70,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_reserved boolean;
begin
  if p_provider not in ('pixabay','google_images','gemini_vision')
    or p_limit < 1 or p_limit > 100
    or p_window_seconds < 1 or p_window_seconds > 60
  then
    return false;
  end if;

  insert into public.product_image_provider_usage(provider, window_started_at, requests, updated_at)
  values (p_provider, now(), 1, now())
  on conflict (provider) do update
    set window_started_at = case
          when public.product_image_provider_usage.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then now()
          else public.product_image_provider_usage.window_started_at
        end,
        requests = case
          when public.product_image_provider_usage.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then 1
          else public.product_image_provider_usage.requests + 1
        end,
        updated_at = now()
    where public.product_image_provider_usage.window_started_at <= now() - make_interval(secs => p_window_seconds)
       or public.product_image_provider_usage.requests < p_limit
  returning true into v_reserved;

  if not found then return false; end if;
  return coalesce(v_reserved, false);
end;
$function$;

revoke all on function public.reserve_product_image_provider_request(text, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_product_image_provider_request(text, integer, integer) to service_role;

create or replace function public.reserve_product_image_discovery(
  p_user_id uuid,
  p_limit integer default 12
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_reserved boolean;
begin
  if p_user_id is null or p_limit < 1 or p_limit > 50 then
    return false;
  end if;

  insert into public.product_image_discovery_usage(user_id, usage_day, requests, updated_at)
  values (p_user_id, current_date, 1, now())
  on conflict (user_id, usage_day)
  do update set requests = public.product_image_discovery_usage.requests + 1,
                updated_at = now()
  where public.product_image_discovery_usage.requests < p_limit
  returning true into v_reserved;

  if not found then
    return false;
  end if;
  return coalesce(v_reserved, false);
end;
$function$;

revoke all on function public.reserve_product_image_discovery(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_product_image_discovery(uuid, integer) to service_role;

comment on table public.product_image_concepts is
  'Service-only Haitian product-name dictionary. Verified terms are based on unique seller votes across multiple shops.';
comment on table public.product_image_term_votes is
  'One immutable naming response per authenticated seller and concept; used for consensus and synonym learning.';
comment on table public.product_image_search_cache is
  'Service-only 24-hour cache for Pixabay and Google Images provider results.';
comment on function public.reserve_product_image_discovery(uuid, integer) is
  'Atomically rate-limits provider-backed image searches per seller and day; service-role only.';
