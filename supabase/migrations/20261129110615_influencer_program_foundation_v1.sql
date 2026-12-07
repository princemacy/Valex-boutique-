create schema if not exists private;

create table if not exists public.influencer_program_config (
  singleton boolean primary key default true check (singleton),
  seller_commission_rate_bps integer not null default 200 check (seller_commission_rate_bps = 200),
  seller_commission_term_days integer not null default 365 check (seller_commission_term_days = 365),
  commission_hold_days integer not null default 7 check (commission_hold_days >= 0 and commission_hold_days <= 60),
  sharing_plan_reference_price numeric(12,2) not null default 4000 check (sharing_plan_reference_price = 4000),
  sharing_plan_price numeric(12,2) not null default 2000 check (sharing_plan_price = 2000),
  updated_at timestamptz not null default now()
);
insert into public.influencer_program_config(singleton)
values (true)
on conflict (singleton) do nothing;

create table if not exists public.influencer_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete restrict,
  full_name text not null,
  public_name text not null,
  bio text,
  content_categories text[] not null default '{}'::text[],
  audience_country text,
  audience_languages text[] not null default '{}'::text[],
  audience_size_estimate bigint check (audience_size_estimate is null or audience_size_estimate >= 0),
  status text not null default 'draft'
    check (status in ('draft','submitted','under_review','verified','rejected','suspended')),
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(full_name)) between 2 and 160),
  check (length(trim(public_name)) between 2 and 100),
  check (bio is null or length(bio) <= 3000),
  check (cardinality(content_categories) <= 30),
  check (cardinality(audience_languages) <= 10)
);

create table if not exists public.influencer_social_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  platform text not null check (platform in ('tiktok','youtube','instagram','facebook')),
  handle text not null,
  profile_url text not null,
  platform_user_id text,
  follower_count bigint check (follower_count is null or follower_count >= 0),
  content_count bigint check (content_count is null or content_count >= 0),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','rejected','disconnected')),
  verification_method text check (verification_method is null or verification_method in ('manual','official_api','oauth')),
  verified_at timestamptz,
  provider_scopes text[] not null default '{}'::text[],
  provider_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, platform),
  check (length(trim(handle)) between 1 and 100),
  check (length(profile_url) <= 500),
  check (profile_url ~* '^https?://')
);

create table if not exists public.influencer_referral_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete restrict,
  code text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  check (code ~ '^[A-Z0-9]{8,16}$')
);

create table if not exists public.influencer_shop_invitations (
  id uuid primary key default gen_random_uuid(),
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  email_normalized text not null,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined','expired','cancelled','shop_created','authorized')),
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(id) on delete restrict,
  accepted_at timestamptz,
  shop_id uuid references public.shops(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email_normalized = lower(trim(email_normalized))),
  check (email_normalized ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);
create index if not exists influencer_shop_invitations_influencer_idx
  on public.influencer_shop_invitations(influencer_id, created_at desc);
create index if not exists influencer_shop_invitations_email_idx
  on public.influencer_shop_invitations(email_normalized, status);

create table if not exists public.influencer_shop_access_requests (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.influencer_shop_invitations(id) on delete restrict,
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  requested_access_level text not null default 'publisher'
    check (requested_access_level in ('publisher','manager','extended')),
  requested_permissions text[] not null default ARRAY['products.read','products.create','products.update','media.manage','metrics.views']::text[],
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check (requested_permissions <@ ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name'
  ]::text[]),
  check ('products.read' = any(requested_permissions)),
  check (
    requested_access_level <> 'publisher'
    or not ('orders.read' = any(requested_permissions))
  ),
  check (
    not ('orders.customer_name' = any(requested_permissions))
    or 'orders.read' = any(requested_permissions)
  )
);
create index if not exists influencer_shop_access_requests_seller_idx
  on public.influencer_shop_access_requests(seller_id, status, created_at desc);
create index if not exists influencer_shop_access_requests_influencer_idx
  on public.influencer_shop_access_requests(influencer_id, status, created_at desc);

create table if not exists public.influencer_shop_attributions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  invitation_id uuid not null references public.influencer_shop_invitations(id) on delete restrict,
  access_request_id uuid not null unique references public.influencer_shop_access_requests(id) on delete restrict,
  commission_rate_bps integer not null default 200 check (commission_rate_bps = 200),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  accepted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at <= starts_at + interval '1 year' + interval '1 minute')
);
create index if not exists influencer_shop_attributions_influencer_term_idx
  on public.influencer_shop_attributions(influencer_id, starts_at, ends_at);
create index if not exists influencer_shop_attributions_shop_term_idx
  on public.influencer_shop_attributions(shop_id, starts_at, ends_at);

create table if not exists public.influencer_shop_access (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  access_request_id uuid not null unique references public.influencer_shop_access_requests(id) on delete restrict,
  access_level text not null check (access_level in ('publisher','manager','extended')),
  permissions text[] not null,
  status text not null default 'active' check (status in ('active','revoked')),
  granted_by uuid not null references public.profiles(id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_by uuid references public.profiles(id) on delete restrict,
  revoked_at timestamptz,
  revocation_note text,
  created_at timestamptz not null default now(),
  check (permissions <@ ARRAY[
    'products.read','products.create','products.update','products.delete',
    'media.manage','metrics.views','orders.read','orders.customer_name'
  ]::text[]),
  check ('products.read' = any(permissions)),
  check (
    access_level <> 'publisher'
    or not ('orders.read' = any(permissions))
  ),
  check (
    not ('orders.customer_name' = any(permissions))
    or 'orders.read' = any(permissions)
  ),
  check (
    (status = 'active' and revoked_at is null and revoked_by is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);
create unique index if not exists influencer_shop_access_one_active_idx
  on public.influencer_shop_access(shop_id, influencer_id)
  where status = 'active';
create index if not exists influencer_shop_access_influencer_idx
  on public.influencer_shop_access(influencer_id, status);
create index if not exists influencer_shop_access_shop_idx
  on public.influencer_shop_access(shop_id, status);

create table if not exists public.influencer_commissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  shop_id uuid not null references public.shops(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  attribution_id uuid not null references public.influencer_shop_attributions(id) on delete restrict,
  base_cents bigint not null check (base_cents >= 0),
  rate_bps integer not null default 200 check (rate_bps = 200),
  amount_cents bigint not null check (amount_cents >= 0),
  reversed_cents bigint not null default 0 check (reversed_cents >= 0),
  status text not null default 'pending'
    check (status in ('pending','available','paid','reversed','cancelled')),
  available_at timestamptz,
  ledger_tx_id uuid references public.ledger_transactions(id) on delete restrict,
  reversal_tx_id uuid references public.ledger_transactions(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reversed_cents <= amount_cents)
);
create index if not exists influencer_commissions_influencer_status_idx
  on public.influencer_commissions(influencer_id, status, created_at desc);
create index if not exists influencer_commissions_shop_idx
  on public.influencer_commissions(shop_id, created_at desc);

create table if not exists public.influencer_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  name text not null,
  description text,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(name)) between 2 and 80),
  check (description is null or length(description) <= 1000)
);
create table if not exists public.influencer_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.influencer_groups(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  invited_by uuid not null references public.profiles(id) on delete restrict,
  role text not null default 'member' check (role in ('owner','member')),
  status text not null default 'invited' check (status in ('invited','active','declined','left','removed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique(group_id,user_id)
);
create index if not exists influencer_group_members_user_idx
  on public.influencer_group_members(user_id,status);

-- A partner attribution is a one-year financial record. Revoking access never edits it.
create or replace function private.influencer_attribution_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'L attribution financiere influenceur est immuable.';
end;
$$;
drop trigger if exists influencer_attribution_immutable_trg
  on public.influencer_shop_attributions;
create trigger influencer_attribution_immutable_trg
before update or delete on public.influencer_shop_attributions
for each row execute function private.influencer_attribution_immutable();

alter table public.influencer_program_config enable row level security;
alter table public.influencer_applications enable row level security;
alter table public.influencer_social_accounts enable row level security;
alter table public.influencer_referral_codes enable row level security;
alter table public.influencer_shop_invitations enable row level security;
alter table public.influencer_shop_access_requests enable row level security;
alter table public.influencer_shop_attributions enable row level security;
alter table public.influencer_shop_access enable row level security;
alter table public.influencer_commissions enable row level security;
alter table public.influencer_groups enable row level security;
alter table public.influencer_group_members enable row level security;

revoke all on public.influencer_program_config,
 public.influencer_applications, public.influencer_social_accounts,
 public.influencer_referral_codes, public.influencer_shop_invitations,
 public.influencer_shop_access_requests, public.influencer_shop_attributions,
 public.influencer_shop_access, public.influencer_commissions,
 public.influencer_groups, public.influencer_group_members
from anon, authenticated;

grant select on public.influencer_program_config,
 public.influencer_applications, public.influencer_social_accounts,
 public.influencer_referral_codes, public.influencer_shop_invitations,
 public.influencer_shop_access_requests, public.influencer_shop_attributions,
 public.influencer_shop_access, public.influencer_commissions,
 public.influencer_groups, public.influencer_group_members
to authenticated;

drop policy if exists influencer_config_admin_read on public.influencer_program_config;
create policy influencer_config_admin_read on public.influencer_program_config
for select to authenticated using (public.is_admin());

drop policy if exists influencer_applications_owner_read on public.influencer_applications;
create policy influencer_applications_owner_read on public.influencer_applications
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists influencer_social_owner_read on public.influencer_social_accounts;
create policy influencer_social_owner_read on public.influencer_social_accounts
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists influencer_code_owner_read on public.influencer_referral_codes;
create policy influencer_code_owner_read on public.influencer_referral_codes
for select to authenticated
using (
  user_id = (select auth.uid())
  and active
  and exists (
    select 1 from public.influencer_applications a
    where a.user_id = (select auth.uid()) and a.status = 'verified'
  )
);

drop policy if exists influencer_invite_participant_read on public.influencer_shop_invitations;
create policy influencer_invite_participant_read on public.influencer_shop_invitations
for select to authenticated
using (
  influencer_id = (select auth.uid())
  or accepted_by = (select auth.uid())
  or (select public.is_admin())
);

drop policy if exists influencer_access_request_participant_read on public.influencer_shop_access_requests;
create policy influencer_access_request_participant_read on public.influencer_shop_access_requests
for select to authenticated
using (
  influencer_id = (select auth.uid())
  or seller_id = (select auth.uid())
  or (select public.is_admin())
);

drop policy if exists influencer_attribution_participant_read on public.influencer_shop_attributions;
create policy influencer_attribution_participant_read on public.influencer_shop_attributions
for select to authenticated
using (
  influencer_id = (select auth.uid())
  or seller_id = (select auth.uid())
  or (select public.is_admin())
);

drop policy if exists influencer_access_participant_read on public.influencer_shop_access;
create policy influencer_access_participant_read on public.influencer_shop_access
for select to authenticated
using (
  influencer_id = (select auth.uid())
  or seller_id = (select auth.uid())
  or (select public.is_admin())
);

drop policy if exists influencer_commission_owner_read on public.influencer_commissions;
create policy influencer_commission_owner_read on public.influencer_commissions
for select to authenticated
using (influencer_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists influencer_group_member_read on public.influencer_groups;
create policy influencer_group_member_read on public.influencer_groups
for select to authenticated
using (
  owner_id = (select auth.uid())
  or exists (
    select 1 from public.influencer_group_members gm
    where gm.group_id = influencer_groups.id
      and gm.user_id = (select auth.uid())
      and gm.status = 'active'
  )
);

drop policy if exists influencer_group_members_self_read on public.influencer_group_members;
create policy influencer_group_members_self_read on public.influencer_group_members
for select to authenticated
using (
  user_id = (select auth.uid())
  or invited_by = (select auth.uid())
  or exists (
    select 1 from public.influencer_groups g
    where g.id = influencer_group_members.group_id
      and g.owner_id = (select auth.uid())
  )
  or (select public.is_admin())
);

comment on table public.influencer_applications is
  'Candidatures influenceurs VAlex. Le statut de verification est gere par le serveur, jamais par le formulaire public.';
comment on table public.influencer_social_accounts is
  'Profils sociaux publics et etat de verification. Ne jamais stocker ici de jetons OAuth ou de secrets de plateforme.';
comment on table public.influencer_shop_access is
  'Acces delegues temporaires aux boutiques. Permissions strictement bornees, sans acces financier ou administratif.';
comment on table public.influencer_shop_attributions is
  'Attribution financiere immuable du parrain vendeur : 2 % pendant un an apres acceptation, independante de la revocation des acces.';
comment on table public.influencer_commissions is
  'Journal des commissions influenceur par commande. Les versements et reversals doivent etre traites par les fonctions comptables dediees.';
