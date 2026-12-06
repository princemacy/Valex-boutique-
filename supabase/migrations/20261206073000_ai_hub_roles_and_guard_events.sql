-- VAlex AI Hub: role-scoped conversation metadata and privacy-safe supervision events.
-- Migration is staged in Git; it is not applied to production from this branch.
alter table public.ai_conversations
  add column if not exists assistant_mode text not null default 'buyer';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ai_conversations'::regclass
      and conname = 'ai_conversations_assistant_mode_check'
  ) then
    alter table public.ai_conversations
      add constraint ai_conversations_assistant_mode_check
      check (assistant_mode in ('buyer','seller','auto'));
  end if;
end $$;

create index if not exists ai_conversations_user_updated_idx
  on public.ai_conversations (user_id, updated_at desc);

create index if not exists ai_conversation_messages_conversation_created_idx
  on public.ai_conversation_messages (conversation_id, created_at asc);

create table if not exists public.ai_guard_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  assistant_mode text not null check (assistant_mode in ('buyer','seller','auto','support','system')),
  task text not null,
  event_code text not null,
  severity text not null check (severity in ('info','low','medium','high','critical')),
  provider text,
  request_id text,
  detail text not null default '',
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists ai_guard_events_created_idx
  on public.ai_guard_events (created_at desc);
create index if not exists ai_guard_events_severity_created_idx
  on public.ai_guard_events (severity, created_at desc);
create index if not exists ai_guard_events_user_created_idx
  on public.ai_guard_events (user_id, created_at desc);

alter table public.ai_guard_events enable row level security;
revoke all on public.ai_guard_events from anon, authenticated;
grant select on public.ai_guard_events to authenticated;
grant insert, select, update, delete on public.ai_guard_events to service_role;

drop policy if exists ai_guard_events_admin_read on public.ai_guard_events;
create policy ai_guard_events_admin_read
  on public.ai_guard_events for select to authenticated
  using (public.is_admin() or public.current_staff_role() is not null);


-- Assistant-authored history is written by the service role only. Clients may
-- submit/edit their own user turns, but cannot forge model responses in context.
drop policy if exists ai_messages_insert_own on public.ai_conversation_messages;
create policy ai_messages_insert_own
  on public.ai_conversation_messages for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and role = 'user'
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_conversation_messages.conversation_id
        and c.user_id = (select auth.uid())
    )
  );

drop policy if exists ai_messages_update_own on public.ai_conversation_messages;
create policy ai_messages_update_own
  on public.ai_conversation_messages for update to authenticated
  using (
    user_id = (select auth.uid())
    and role = 'user'
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_conversation_messages.conversation_id
        and c.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and role = 'user'
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_conversation_messages.conversation_id
        and c.user_id = (select auth.uid())
    )
  );


-- Safe public view of the currently active credit rates; no payment or secret data.
create or replace function public.ai_public_costs()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $ai_costs$
  select jsonb_build_object(
    'costs',
    coalesce(jsonb_agg(jsonb_build_object(
      'code', code, 'side', side, 'kind', kind,
      'cost_min', cost_min, 'cost_max', cost_max
    ) order by code), '[]'::jsonb)
  )
  from public.credit_costs
  where active = true
    and (code like 'buyer_%' or code like 'seller_%' or code like 'photo_%');
$ai_costs$;

revoke all on function public.ai_public_costs() from public, anon;
grant execute on function public.ai_public_costs() to authenticated;
comment on function public.ai_public_costs() is
  'Returns active VAlex AI credit rates only; used by the assistant UI to display server-configured costs.';

comment on table public.ai_guard_events is
  'Privacy-safe AI supervision events. Do not store full prompts, responses, secrets, or customer documents here.';

-- Cloudflare credentials are written only by a verified QG administrator (AAL2).
-- The token is stored server-side in the private secrets table, never in browser storage.
create or replace function public.admin_cloudflare_config_set(p_account_id text, p_api_token text)
returns boolean
language plpgsql
security definer
set search_path = public, private, pg_temp
as $cf_config$
begin
  if coalesce(public.current_staff_role(),'') <> 'admin' or coalesce(public.current_aal(),'aal1') <> 'aal2' then
    raise exception 'QG administrator with MFA required' using errcode = '42501';
  end if;
  if p_account_id is null or p_api_token is null
     or p_account_id !~ '^[a-fA-F0-9]{32} or length(p_api_token) > 300
     or p_api_token ~ '[[:space:]]' then
    raise exception 'Invalid Cloudflare credential format' using errcode = '22023';
  end if;
  insert into private.secrets(name,value,updated_at)
    values ('cloudflare_account',p_account_id,now()),
           ('cloudflare_token',p_api_token,now())
  on conflict (name) do update set value=excluded.value, updated_at=now();
  return true;
end;
$cf_config$;

revoke all on function public.admin_cloudflare_config_set(text,text) from public, anon;
grant execute on function public.admin_cloudflare_config_set(text,text) to authenticated;
comment on function public.admin_cloudflare_config_set(text,text) is
  'Stores a verified Cloudflare Workers AI token in private.secrets. QG admin + AAL2 only.';


     or length(p_api_token) < 30 or length(p_api_token) > 300
     or p_api_token ~ '[[:space:]]' then
    raise exception 'Invalid Cloudflare credential format' using errcode = '22023';
  end if;
  insert into private.secrets(name,value,updated_at)
    values ('cloudflare_account',p_account_id,now()),
           ('cloudflare_token',p_api_token,now())
  on conflict (name) do update set value=excluded.value, updated_at=now();
  return true;
end;
$cf_config$;

revoke all on function public.admin_cloudflare_config_set(text,text) from public, anon;
grant execute on function public.admin_cloudflare_config_set(text,text) to authenticated;
comment on function public.admin_cloudflare_config_set(text,text) is
  'Stores a verified Cloudflare Workers AI token in private.secrets. QG admin + AAL2 only.';

