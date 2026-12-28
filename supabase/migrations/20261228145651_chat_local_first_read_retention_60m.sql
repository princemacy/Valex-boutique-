begin;

-- Chat V2 local-first retention: a message is purgeable only after every
-- recipient active when it was sent has locally saved and read it.
alter table public.chat_messages
  add column if not exists read_confirmed_at timestamptz,
  add column if not exists purge_after timestamptz,
  add column if not exists purge_claimed_at timestamptz,
  add column if not exists purge_claim_token uuid,
  add column if not exists purge_attempts integer not null default 0;

create index if not exists chat_messages_retention_due_idx
  on public.chat_messages (purge_after, purge_claimed_at)
  where purge_after is not null;

create table if not exists public.chat_message_local_saves (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null,
  saved_at timestamptz not null default now(),
  read_at timestamptz,
  primary key (message_id, user_id)
);

alter table public.chat_message_local_saves enable row level security;
revoke all on table public.chat_message_local_saves from public, anon, authenticated;
grant all on table public.chat_message_local_saves to service_role;

-- Never retain message excerpts in the conversation inbox preview.
update public.chat_threads
set last_text = 'Nouveau message'
where last_message_id is not null
  and coalesce(last_text, '') <> 'Nouveau message';

create or replace function public.chat_after_message()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  th record;
  v_owner uuid;
  v_reply text;
begin
  update public.chat_threads
  set last_message_id = new.id,
      last_text = 'Nouveau message',
      last_at = new.created_at
  where id = new.thread_id;

  if new.is_auto then
    return new;
  end if;

  update public.chat_members
  set last_delivered_message_id = greatest(last_delivered_message_id, new.id),
      last_read_message_id = greatest(last_read_message_id, new.id),
      accepted = true
  where thread_id = new.thread_id and user_id = new.sender_id;

  select kind, shop_id into th
  from public.chat_threads
  where id = new.thread_id;

  if th.kind = 'shop' and th.shop_id is not null then
    select owner_id into v_owner from public.shops where id = th.shop_id;
    if v_owner is not null and new.sender_id <> v_owner then
      select auto_reply into v_reply
      from public.chat_shop_settings
      where shop_id = th.shop_id
        and enabled
        and btrim(coalesce(auto_reply, '')) <> '';

      if v_reply is not null and not exists (
        select 1 from public.chat_messages
        where thread_id = new.thread_id
          and is_auto
          and created_at > now() - interval '12 hours'
      ) then
        insert into public.chat_messages (thread_id, sender_id, kind, body, is_auto)
        values (new.thread_id, v_owner, 'text', v_reply, true);
      end if;
    end if;
  end if;

  return new;
end
$function$;

create or replace function public.chat_push()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  th record;
  r record;
begin
  if new.kind = 'system' then
    return new;
  end if;

  select kind, title into th
  from public.chat_threads
  where id = new.thread_id;

  -- Push providers and lock screens receive no message text, media type,
  -- preview, product details, location, or attachment information.
  for r in
    select user_id
    from public.chat_members
    where thread_id = new.thread_id
      and left_at is null
      and user_id <> new.sender_id
      and (accepted or th.kind = 'direct')
      and (muted_until is null or muted_until < now())
  loop
    if not public.chat_is_blocked_between(new.sender_id, r.user_id) then
      perform public.push_to(
        r.user_id,
        'Nouveau message sur VAlex',
        'Vous avez reçu un nouveau message. Ouvrez VAlex pour le consulter.',
        'speech_balloon'
      );
    end if;
  end loop;

  return new;
exception when others then
  -- A failed push must never block message delivery.
  return new;
end
$function$;

create or replace function private.chat_schedule_message_retention(
  p_thread uuid,
  p_message_ids bigint[]
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_count integer := 0;
begin
  with eligible as (
    select
      m.id,
      max(s.read_at) as final_read_at,
      count(cm.user_id) as recipient_count,
      count(s.user_id) filter (where s.read_at is not null) as confirmed_count,
      bool_or(m.is_auto) as is_auto
    from public.chat_messages m
    join public.chat_members cm
      on cm.thread_id = m.thread_id
     and cm.user_id <> m.sender_id
     and (cm.left_at is null or cm.left_at > m.created_at)
     and cm.joined_at <= m.created_at
    left join public.chat_message_local_saves s
      on s.message_id = m.id
     and s.user_id = cm.user_id
    where m.thread_id = p_thread
      and m.id = any(coalesce(p_message_ids, array[]::bigint[]))
      and m.purge_after is null
      and m.kind <> 'system'
    group by m.id
  ),
  due as (
    select id, final_read_at
    from eligible
    where recipient_count > 0
      and confirmed_count = recipient_count
      and final_read_at is not null
      and (
        is_auto
        or exists (
          select 1
          from public.chat_message_local_saves sender_save
          join public.chat_messages sender_message on sender_message.id = sender_save.message_id
          where sender_save.message_id = eligible.id
            and sender_save.user_id = sender_message.sender_id
            and sender_save.saved_at is not null
        )
      )
  )
  update public.chat_messages m
  set read_confirmed_at = due.final_read_at,
      purge_after = due.final_read_at + interval '60 minutes'
  from due
  where m.id = due.id
    and m.purge_after is null;

  get diagnostics v_count = row_count;
  return v_count;
end
$function$;

revoke all on function private.chat_schedule_message_retention(uuid, bigint[]) from public, anon, authenticated;
grant execute on function private.chat_schedule_message_retention(uuid, bigint[]) to postgres;

create or replace function public.chat_confirm_local_read(
  p_thread uuid,
  p_message_ids bigint[]
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_max_id bigint;
  v_saved integer := 0;
  v_scheduled integer := 0;
  v_previous_read bigint := 0;
  v_first_unread bigint;
  v_read_through bigint;
begin
  if v_user is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if coalesce(cardinality(p_message_ids), 0) = 0 then
    return 0;
  end if;
  if cardinality(p_message_ids) > 100 then
    raise exception 'trop de messages dans la confirmation locale';
  end if;

  insert into public.chat_message_local_saves (message_id, user_id, saved_at, read_at)
  select m.id, v_user, now(),
         case when m.sender_id <> v_user then now() else null end
  from public.chat_messages m
  where m.thread_id = p_thread
    and m.id = any(p_message_ids)
    and m.kind <> 'system'
  on conflict (message_id, user_id) do update
    set saved_at = least(public.chat_message_local_saves.saved_at, excluded.saved_at),
        read_at = coalesce(public.chat_message_local_saves.read_at, excluded.read_at);

  get diagnostics v_saved = row_count;

  select coalesce(last_read_message_id, 0) into v_previous_read
  from public.chat_members
  where thread_id = p_thread
    and user_id = v_user
    and left_at is null
  for update;

  select max(m.id) into v_max_id
  from public.chat_messages m
  where m.thread_id = p_thread
    and m.id = any(p_message_ids);

  if v_max_id is not null then
    update public.chat_members
    set last_delivered_message_id = greatest(last_delivered_message_id, v_max_id)
    where thread_id = p_thread
      and user_id = v_user
      and left_at is null;

    -- Find the earliest incoming message still unread, then advance only
    -- to the last row before it. A previously read later message can therefore
    -- be counted once the user eventually reads the older gap.
    select min(m.id) into v_first_unread
    from public.chat_messages m
    where m.thread_id = p_thread
      and m.id > coalesce(v_previous_read, 0)
      and m.sender_id <> v_user
      and m.kind <> 'system'
      and not exists (
        select 1
        from public.chat_message_local_saves local_save
        where local_save.message_id = m.id
          and local_save.user_id = v_user
          and local_save.read_at is not null
      );

    select max(m.id) into v_read_through
    from public.chat_messages m
    where m.thread_id = p_thread
      and m.id > coalesce(v_previous_read, 0)
      and (v_first_unread is null or m.id < v_first_unread);

    if v_read_through is not null then
      update public.chat_members
      set last_read_message_id = greatest(last_read_message_id, v_read_through)
      where thread_id = p_thread
        and user_id = v_user
        and left_at is null;
    end if;
  end if;

  v_scheduled := private.chat_schedule_message_retention(p_thread, p_message_ids);
  return v_saved;
end
$function$;

revoke all on function public.chat_confirm_local_read(uuid, bigint[]) from public, anon;
grant execute on function public.chat_confirm_local_read(uuid, bigint[]) to authenticated;

create or replace function public.chat_retention_claim_due(p_limit integer default 100)
returns table (
  message_id bigint,
  attachment_bucket text,
  attachment_path text,
  claim_token uuid
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
begin
  return query
  with candidates as (
    select m.id
    from public.chat_messages m
    where m.purge_after <= now()
      and (
        m.purge_claimed_at is null
        or m.purge_claimed_at < now() - interval '10 minutes'
      )
    order by m.purge_after, m.id
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  )
  update public.chat_messages m
  set purge_claimed_at = now(),
      purge_claim_token = gen_random_uuid(),
      purge_attempts = m.purge_attempts + 1
  from candidates c
  where m.id = c.id
  returning m.id, m.attachment_bucket, m.attachment_path, m.purge_claim_token;
end
$function$;

create or replace function public.chat_retention_finalize(
  p_message_id bigint,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_deleted integer := 0;
  v_thread uuid;
begin
  select thread_id into v_thread
  from public.chat_messages
  where id = p_message_id
    and purge_claim_token = p_claim_token
    and purge_after <= now()
  for update;

  if not found then
    return false;
  end if;

  -- Keep the moderation category/status, but do not retain free-text excerpts
  -- attached to a report after the underlying message is purged.
  update public.chat_reports
  set details = null
  where message_id = p_message_id;

  delete from public.chat_messages
  where id = p_message_id
    and purge_claim_token = p_claim_token
    and purge_after <= now();

  get diagnostics v_deleted = row_count;
  if v_deleted = 1 then
    update public.chat_threads t
    set last_message_id = (
          select m.id from public.chat_messages m
          where m.thread_id = v_thread
          order by m.id desc limit 1
        ),
        last_text = case when exists (
          select 1 from public.chat_messages m where m.thread_id = v_thread
        ) then 'Nouveau message' else null end,
        last_at = coalesce((
          select m.created_at from public.chat_messages m
          where m.thread_id = v_thread
          order by m.id desc limit 1
        ), t.created_at)
    where t.id = v_thread;
  end if;
  return v_deleted = 1;
end
$function$;

create or replace function public.chat_retention_release(
  p_message_id bigint,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_updated integer := 0;
begin
  update public.chat_messages
  set purge_claimed_at = null,
      purge_claim_token = null
  where id = p_message_id
    and purge_claim_token = p_claim_token;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end
$function$;

revoke all on function public.chat_retention_claim_due(integer) from public, anon, authenticated;
revoke all on function public.chat_retention_finalize(bigint, uuid) from public, anon, authenticated;
revoke all on function public.chat_retention_release(bigint, uuid) from public, anon, authenticated;
grant execute on function public.chat_retention_claim_due(integer) to service_role;
grant execute on function public.chat_retention_finalize(bigint, uuid) to service_role;
grant execute on function public.chat_retention_release(bigint, uuid) to service_role;

-- One random shared secret protects the scheduled Edge Function. Store it in Vault.
do $vault_secret$
begin
  if not exists (
    select 1 from vault.secrets where name = 'chat_retention_dispatch_key'
  ) then
    perform vault.create_secret(
      gen_random_uuid()::text,
      'chat_retention_dispatch_key',
      'Private dispatch key for scheduled Chat V2 message retention',
      null
    );
  end if;
end
$vault_secret$;

select cron.unschedule('valex-chat-retention')
where exists (select 1 from cron.job where jobname = 'valex-chat-retention');

select cron.schedule(
  'valex-chat-retention',
  '* * * * *',
  $cron$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
        || '/functions/v1/chat-retention-cleanup',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-valex-chat-retention-key',
        (select decrypted_secret from vault.decrypted_secrets where name = 'chat_retention_dispatch_key')
      ),
      body := jsonb_build_object('batch_size', 100),
      timeout_milliseconds := 20000
    ) as request_id;
  $cron$
);

commit;
