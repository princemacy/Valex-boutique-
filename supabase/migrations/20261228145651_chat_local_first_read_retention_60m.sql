begin;

-- Chat V2 local-first retention: a message is purgeable only after every
-- recipient active when it was sent has locally saved and read it.
alter table public.chat_messages
  add column if not exists sender_device_id uuid,
  add column if not exists read_confirmed_at timestamptz,
  add column if not exists purge_after timestamptz,
  add column if not exists purge_claimed_at timestamptz,
  add column if not exists purge_claim_token uuid,
  add column if not exists purge_attempts integer not null default 0;

alter table public.push_subscriptions
  add column if not exists device_id uuid;

create index if not exists chat_messages_retention_due_idx
  on public.chat_messages (purge_after, purge_claimed_at)
  where purge_after is not null;

create table if not exists private.chat_devices (
  user_id uuid not null,
  device_id uuid not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, device_id)
);

create index if not exists chat_devices_active_idx
  on private.chat_devices (user_id, last_seen_at desc)
  where revoked_at is null;

alter table private.chat_devices enable row level security;
revoke all on table private.chat_devices from public, anon, authenticated;
grant all on table private.chat_devices to service_role;

create table if not exists private.chat_message_device_receipts (
  message_id bigint not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null,
  device_id uuid not null,
  device_role text not null check (device_role in ('sender','recipient')),
  saved_at timestamptz,
  read_at timestamptz,
  primary key (message_id, user_id, device_id),
  foreign key (user_id, device_id)
    references private.chat_devices(user_id, device_id) on delete cascade
);

create index if not exists chat_message_device_receipts_waiting_idx
  on private.chat_message_device_receipts (message_id, device_role, user_id, device_id);

alter table private.chat_message_device_receipts enable row level security;
revoke all on table private.chat_message_device_receipts from public, anon, authenticated;
grant all on table private.chat_message_device_receipts to service_role;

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

  -- Capture every known, recently active recipient installation at send time.
  -- Newly registered installations are added later by chat_register_device().
  if new.kind <> 'system' then
    insert into private.chat_message_device_receipts
      (message_id, user_id, device_id, device_role)
    select new.id, cm.user_id, d.device_id, 'recipient'
    from public.chat_members cm
    join private.chat_devices d
      on d.user_id = cm.user_id
     and d.revoked_at is null
     and d.last_seen_at >= now() - interval '90 days'
    where cm.thread_id = new.thread_id
      and cm.user_id <> new.sender_id
      and cm.left_at is null
      and cm.joined_at <= new.created_at
    on conflict (message_id, user_id, device_id) do nothing;

    if not coalesce(new.is_auto, false) and new.sender_device_id is not null
       and exists (
         select 1 from private.chat_devices d
         where d.user_id = new.sender_id
           and d.device_id = new.sender_device_id
           and d.revoked_at is null
       ) then
      insert into private.chat_message_device_receipts
        (message_id, user_id, device_id, device_role)
      values (new.id, new.sender_id, new.sender_device_id, 'sender')
      on conflict (message_id, user_id, device_id) do nothing;
    end if;
  end if;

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
      max(r.read_at) filter (
        where r.device_role = 'recipient'
          and recipient_member.user_id is not null
          and active_device.device_id is not null
      ) as final_read_at,
      (
        select count(*)
        from public.chat_members cm
        where cm.thread_id = m.thread_id
          and cm.user_id <> m.sender_id
          and cm.left_at is null
          and cm.joined_at <= m.created_at
      ) as recipient_user_count,
      count(distinct r.user_id) filter (
        where r.device_role = 'recipient'
          and recipient_member.user_id is not null
          and active_device.device_id is not null
      ) as targeted_user_count,
      count(r.device_id) filter (
        where r.device_role = 'recipient'
          and recipient_member.user_id is not null
          and active_device.device_id is not null
      ) as recipient_device_count,
      count(r.device_id) filter (
        where r.device_role = 'recipient'
          and recipient_member.user_id is not null
          and active_device.device_id is not null
          and r.saved_at is not null
          and r.read_at is not null
      ) as confirmed_device_count,
      count(r.device_id) filter (
        where r.device_role = 'sender'
          and r.user_id = m.sender_id
          and active_device.device_id is not null
          and r.saved_at is not null
      ) as sender_saved_device_count,
      coalesce(m.is_auto, false) as is_auto
    from public.chat_messages m
    left join private.chat_message_device_receipts r
      on r.message_id = m.id
    left join public.chat_members recipient_member
      on recipient_member.thread_id = m.thread_id
     and recipient_member.user_id = r.user_id
     and recipient_member.user_id <> m.sender_id
     and recipient_member.left_at is null
     and recipient_member.joined_at <= m.created_at
    left join private.chat_devices active_device
      on active_device.user_id = r.user_id
     and active_device.device_id = r.device_id
     and active_device.revoked_at is null
     and active_device.last_seen_at >= now() - interval '90 days'
    where m.thread_id = p_thread
      and m.id = any(coalesce(p_message_ids, array[]::bigint[]))
      and m.purge_after is null
      and m.kind <> 'system'
    group by m.id
  ),
  due as (
    select id, final_read_at
    from eligible
    where recipient_user_count > 0
      and targeted_user_count = recipient_user_count
      and recipient_device_count > 0
      and confirmed_device_count = recipient_device_count
      and final_read_at is not null
      and (is_auto or sender_saved_device_count > 0)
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

create or replace function public.chat_register_device(
  p_thread uuid,
  p_device_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_message record;
  v_rows integer;
  v_sender_device_changed boolean;
begin
  if v_user is null or p_device_id is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation ou appareil indisponible';
  end if;

  insert into private.chat_devices(user_id, device_id, last_seen_at, revoked_at)
  values (v_user, p_device_id, now(), null)
  on conflict (user_id, device_id) do update
    set last_seen_at = now(),
        revoked_at = null;

  for v_message in
    select m.id, m.sender_id, m.sender_device_id
    from public.chat_messages m
    join public.chat_members cm
      on cm.thread_id = m.thread_id
     and cm.user_id = v_user
     and cm.left_at is null
     and cm.joined_at <= m.created_at
    where m.thread_id = p_thread
      and m.kind <> 'system'
      and (m.purge_after is null or m.purge_after > now())
    order by m.id
    for update of m
  loop
    if v_message.sender_id = v_user then
      v_sender_device_changed := false;
      if v_message.sender_device_id is null or not exists (
        select 1
        from private.chat_devices existing_sender_device
        where existing_sender_device.user_id = v_user
          and existing_sender_device.device_id = v_message.sender_device_id
          and existing_sender_device.revoked_at is null
          and existing_sender_device.last_seen_at >= now() - interval '90 days'
      ) then
        update public.chat_messages
        set sender_device_id = p_device_id
        where id = v_message.id
          and sender_id = v_user
        returning sender_device_id into v_message.sender_device_id;
        v_sender_device_changed := true;
      end if;

      if v_message.sender_device_id = p_device_id then
        if v_sender_device_changed then
          insert into private.chat_message_device_receipts
            (message_id, user_id, device_id, device_role)
          values (v_message.id, v_user, p_device_id, 'sender')
          on conflict (message_id, user_id, device_id) do update
            set saved_at = null,
                read_at = null;
          update public.chat_messages
          set read_confirmed_at = null,
              purge_after = null,
              purge_claimed_at = null,
              purge_claim_token = null
          where id = v_message.id
            and purge_after > now();
        else
          insert into private.chat_message_device_receipts
            (message_id, user_id, device_id, device_role)
          values (v_message.id, v_user, p_device_id, 'sender')
          on conflict (message_id, user_id, device_id) do nothing;
        end if;
      end if;
    else
      insert into private.chat_message_device_receipts
        (message_id, user_id, device_id, device_role)
      values (v_message.id, v_user, p_device_id, 'recipient')
      on conflict (message_id, user_id, device_id) do nothing;

      get diagnostics v_rows = row_count;
      if v_rows > 0 then
        update public.chat_messages
        set read_confirmed_at = null,
            purge_after = null,
            purge_claimed_at = null,
            purge_claim_token = null
        where id = v_message.id
          and purge_after > now();
      end if;
    end if;
  end loop;

  return true;
end
$function$;

create or replace function public.chat_confirm_local_read(
  p_thread uuid,
  p_message_ids bigint[],
  p_device_id uuid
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
  if v_user is null or p_device_id is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if coalesce(cardinality(p_message_ids), 0) = 0 then
    return 0;
  end if;
  if cardinality(p_message_ids) > 100 then
    raise exception 'trop de messages dans la confirmation locale';
  end if;

  update private.chat_devices
  set last_seen_at = now()
  where user_id = v_user
    and device_id = p_device_id
    and revoked_at is null;

  if not found then
    raise exception 'appareil non enregistré';
  end if;

  update private.chat_message_device_receipts r
  set saved_at = coalesce(r.saved_at, now()),
      read_at = case
        when r.device_role = 'recipient' then coalesce(r.read_at, now())
        else null
      end
  from public.chat_messages m
  where r.message_id = m.id
    and r.message_id = any(p_message_ids)
    and r.user_id = v_user
    and r.device_id = p_device_id
    and m.thread_id = p_thread
    and m.kind <> 'system';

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

    -- The account-wide read cursor advances only across incoming messages
    -- read on at least one registered device. Retention is still per device.
    select min(m.id) into v_first_unread
    from public.chat_messages m
    where m.thread_id = p_thread
      and m.id > coalesce(v_previous_read, 0)
      and m.sender_id <> v_user
      and m.kind <> 'system'
      and not exists (
        select 1
        from private.chat_message_device_receipts r
        where r.message_id = m.id
          and r.user_id = v_user
          and r.device_role = 'recipient'
          and r.read_at is not null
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

revoke all on function public.chat_register_device(uuid, uuid) from public, anon;
grant execute on function public.chat_register_device(uuid, uuid) to authenticated;
revoke all on function public.chat_confirm_local_read(uuid, bigint[], uuid) from public, anon;
grant execute on function public.chat_confirm_local_read(uuid, bigint[], uuid) to authenticated;

create or replace function public.chat_retention_claim_due(p_limit integer default 100)
returns table (
  message_id bigint,
  sender_id uuid,
  thread_id uuid,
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
  returning m.id, m.sender_id, m.thread_id,
            m.attachment_bucket, m.attachment_path, m.purge_claim_token;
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


drop function if exists public.push_subscribe(text, text, text, text);

create or replace function public.push_subscribe(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null,
  p_device_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, private, pg_temp
as $function$
declare
  me uuid := auth.uid();
  v_endpoint text;
  v_hash text;
  v_id uuid;
  v_active int;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  v_endpoint := trim(coalesce(p_endpoint, ''));
  if length(v_endpoint) < 20 or length(v_endpoint) > 2000
     or v_endpoint !~ '^https://[^[:space:]]+$' then
    raise exception 'Adresse push invalide.';
  end if;
  if p_p256dh is null or length(trim(p_p256dh)) < 20
     or length(trim(p_p256dh)) > 200 then
    raise exception 'Cle push invalide.';
  end if;
  if p_auth is null or length(trim(p_auth)) < 8
     or length(trim(p_auth)) > 200 then
    raise exception 'Secret push invalide.';
  end if;
  if p_user_agent is not null and length(p_user_agent) > 300 then
    raise exception 'Navigateur non reconnu.';
  end if;

  if p_device_id is not null then
    insert into private.chat_devices(user_id, device_id, last_seen_at, revoked_at)
    values (me, p_device_id, now(), null)
    on conflict (user_id, device_id) do update
      set last_seen_at = now(),
          revoked_at = null;
  end if;

  v_hash := encode(extensions.digest(v_endpoint, 'sha256'), 'hex');

  select count(*) into v_active
  from public.push_subscriptions
  where user_id = me and status = 'active' and endpoint_hash <> v_hash;
  if v_active >= 10 then
    raise exception 'Trop d''abonnements push actifs.';
  end if;

  insert into public.push_subscriptions(
    user_id, endpoint, endpoint_hash, p256dh, auth, user_agent, device_id
  ) values (
    me, v_endpoint, v_hash, trim(p_p256dh), trim(p_auth),
    nullif(trim(p_user_agent), ''), p_device_id
  )
  on conflict (endpoint_hash) do update
  set p256dh = excluded.p256dh,
      auth = excluded.auth,
      user_agent = excluded.user_agent,
      device_id = coalesce(excluded.device_id, public.push_subscriptions.device_id),
      status = 'active',
      revoked_at = null,
      failure_count = 0,
      last_seen_at = now()
  where public.push_subscriptions.user_id = excluded.user_id
  returning id into v_id;

  if v_id is null then
    raise exception 'Abonnement deja lie a un autre compte.';
  end if;
  return v_id;
end
$function$;

revoke all on function public.push_subscribe(text, text, text, text, uuid) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text, uuid) to authenticated;

commit;
