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

comment on table public.ai_guard_events is
  'Privacy-safe AI supervision events. Do not store full prompts, responses, secrets, or customer documents here.';
