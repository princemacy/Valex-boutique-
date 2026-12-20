-- VAlex Chat V2: contact discovery, privacy controls, one-message first contact,
-- idempotent sends and exact delivery/read cursors.
-- Additive and reversible where possible. Never removes existing conversations.

begin;

alter table public.chat_privacy
  add column if not exists show_in_directory boolean not null default true;

comment on column public.chat_privacy.show_in_directory is
  'Autorise ou non la découverte du profil dans la recherche de contacts VAlex. Les conversations existantes restent accessibles.';

alter table public.chat_messages
  add column if not exists client_msg_id uuid;

create unique index if not exists chat_messages_client_msg_id_uidx
  on public.chat_messages (thread_id, sender_id, client_msg_id)
  where client_msg_id is not null;

create index if not exists profiles_chat_display_name_prefix_idx
  on public.profiles (
    lower(btrim(concat_ws(' ', nullif(first_name, ''), nullif(last_name, '')))) text_pattern_ops
  );

create index if not exists profiles_chat_username_prefix_idx
  on public.profiles (lower(username) text_pattern_ops)
  where username is not null;

create index if not exists profiles_chat_valex_number_prefix_idx
  on public.profiles (valex_number text_pattern_ops)
  where valex_number is not null;

-- The phone itself is never returned by search. Only its normalized prefix is
-- used to find a public, directory-visible profile.
create index if not exists profiles_chat_phone_prefix_idx
  on public.profiles ((regexp_replace(coalesce(phone, ''), '\\D', '', 'g')) text_pattern_ops)
  where phone is not null;

create index if not exists chat_messages_sender_created_idx
  on public.chat_messages (sender_id, created_at desc);

create index if not exists chat_messages_reply_to_idx
  on public.chat_messages (reply_to)
  where reply_to is not null;

create index if not exists chat_messages_product_id_idx
  on public.chat_messages (product_id)
  where product_id is not null;

create index if not exists chat_threads_created_by_idx
  on public.chat_threads (created_by, created_at desc);

create index if not exists chat_threads_shop_id_idx
  on public.chat_threads (shop_id)
  where shop_id is not null;

create or replace function public.chat_search_contacts(q text)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  is_verified boolean,
  account_number text,
  can_message boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
  with input as (
    select
      regexp_replace(lower(btrim(coalesce(q, ''))), '^@', '') as term,
      regexp_replace(btrim(coalesce(q, '')), '\D', '', 'g') as digits
  ),
  normalized as (
    select
      term,
      case
        when digits like '487%' and length(digits) >= 4 then substr(digits, 4)
        else digits
      end as number_prefix,
      digits as phone_prefix
    from input
  )
  select
    p.id,
    p.username,
    coalesce(
      nullif(trim(concat_ws(' ', nullif(p.first_name, ''), nullif(p.last_name, ''))), ''),
      p.username
    )::text as display_name,
    p.avatar_url,
    p.is_verified,
    (coalesce(p.valex_identifier, '487') || coalesce(p.valex_number, ''))::text as account_number,
    (coalesce(cp.who_can_message, 'everyone') <> 'nobody') as can_message
  from public.profiles p
  left join public.chat_privacy cp on cp.user_id = p.id
  cross join normalized n
  where auth.uid() is not null
    and n.term <> ''
    and p.id <> auth.uid()
    and not coalesce(p.is_blocked, false)
    and not public.chat_is_blocked_between(auth.uid(), p.id)
    and coalesce(cp.show_in_directory, true)
    and (
      (
        char_length(n.term) >= 2
        and (
          lower(coalesce(p.username, '')) like n.term || '%'
          or lower(btrim(concat_ws(' ', nullif(p.first_name, ''), nullif(p.last_name, '')))) like n.term || '%'
        )
      )
      or (
        char_length(n.number_prefix) >= 2
        and p.valex_number like n.number_prefix || '%'
      )
      or (
        char_length(n.phone_prefix) >= 4
        and regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g') like n.phone_prefix || '%'
      )
    )
  order by
    case
      when char_length(n.number_prefix) >= 2 and p.valex_number like n.number_prefix || '%' then 0
      when char_length(n.phone_prefix) >= 4 and regexp_replace(coalesce(p.phone, ''), '\\D', '', 'g') like n.phone_prefix || '%' then 1
      else 2
    end,
    p.username
  limit 20;
$function$;

revoke all on function public.chat_search_contacts(text) from public, anon;
grant execute on function public.chat_search_contacts(text) to authenticated, service_role;

create or replace function public.chat_start_direct(other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  me uuid := auth.uid();
  k text;
  t uuid;
  pol text;
begin
  if me is null then raise exception 'non connecte'; end if;
  if other = me then raise exception 'impossible de s ecrire a soi-meme'; end if;
  if not exists (select 1 from profiles where id = other) then raise exception 'utilisateur introuvable'; end if;
  if coalesce((select is_blocked from profiles where id = other), false) then
    raise exception 'ce profil n est pas disponible';
  end if;

  k := least(me::text, other::text) || ':' || greatest(me::text, other::text);
  select id into t from chat_threads where direct_key = k;

  -- Les conversations déjà ouvertes restent accessibles même si le profil
  -- n'est plus découvrable dans l'annuaire.
  if t is not null then
    update chat_members set left_at = null where thread_id = t and user_id = me;
    return t;
  end if;

  if chat_is_blocked_between(me, other) then raise exception 'conversation impossible'; end if;
  if coalesce((select show_in_directory from chat_privacy where user_id = other), true) = false then
    raise exception 'ce profil ne peut pas etre trouve dans la recherche de contacts';
  end if;
  if (select count(*) from chat_threads where created_by = me and kind = 'direct' and created_at > now() - interval '1 day') >= 30 then
    raise exception 'limite de nouvelles discussions atteinte pour aujourd hui';
  end if;

  select coalesce((select who_can_message from chat_privacy where user_id = other), 'everyone') into pol;
  if pol = 'nobody' then raise exception 'cette personne n accepte pas de nouveaux messages'; end if;

  insert into chat_threads (kind, created_by, direct_key)
  values ('direct', me, k)
  returning id into t;

  insert into chat_members (thread_id, user_id, role, accepted)
  values (t, me, 'member', true);

  insert into chat_members (thread_id, user_id, role, accepted)
  values (t, other, 'member', pol <> 'requests');

  return t;
end
$function$;

revoke all on function public.chat_start_direct(uuid) from public, anon;
grant execute on function public.chat_start_direct(uuid) to authenticated, service_role;

-- Preserve current message validation and exclude an idempotent retry from the rate counter.
create or replace function public.chat_before_message()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and new.sender_id = auth.uid() then
    if new.client_msg_id is not null and exists (
      select 1 from public.chat_messages prior
      where prior.thread_id = new.thread_id
        and prior.sender_id = new.sender_id
        and prior.client_msg_id = new.client_msg_id
    ) then
      return new;
    end if;
    new.is_auto := false;
    new.attachment_bucket := 'chat-media';
    if new.kind = 'system' then raise exception 'type de message interdit'; end if;
    if (select count(*) from public.chat_messages where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 40 then
      raise exception 'trop de messages, ralentis un peu';
    end if;
    if new.reply_to is not null and not exists (select 1 from public.chat_messages where id = new.reply_to and thread_id = new.thread_id) then
      raise exception 'message de reponse invalide';
    end if;
    if new.kind = 'text' and btrim(new.body) = '' then raise exception 'message vide'; end if;
    if new.kind in ('image','voice','video','file') then
      if new.attachment_path is null or new.attachment_path !~* ('^' || new.sender_id::text || '/' || new.thread_id::text || '/[0-9a-f-]{36}[.][a-z0-9]{2,4}
returns trigger
language plpgsql
set search_path = public
as $function$
declare
  v_kind text;
  v_first_sender uuid;
begin
  -- Keep the normal RLS/trigger identity checks authoritative.
  if auth.uid() is null or new.sender_id is distinct from auth.uid() then
    return new;
  end if;

  -- An idempotent retry of the same logical send is not a second message.
  if new.client_msg_id is not null and exists (
    select 1
    from public.chat_messages prior
    where prior.thread_id = new.thread_id
      and prior.sender_id = new.sender_id
      and prior.client_msg_id = new.client_msg_id
  ) then
    return new;
  end if;

  select kind into v_kind
  from public.chat_threads
  where id = new.thread_id;

  if v_kind <> 'direct' then
    return new;
  end if;

  -- Serialize first-contact checks per direct conversation. Without this
  -- lock, two concurrent first messages could both observe an empty thread.
  perform pg_advisory_xact_lock(hashtextextended(new.thread_id::text, 0));

  select sender_id into v_first_sender
  from public.chat_messages
  where thread_id = new.thread_id
  order by id asc
  limit 1;

  -- The original initiator may send one opening message only. Until the
  -- recipient replies, any subsequent send by that initiator is rejected.
  if v_first_sender = auth.uid() and not exists (
    select 1
    from public.chat_messages reply
    where reply.thread_id = new.thread_id
      and reply.sender_id <> v_first_sender
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Votre premier message a deja ete envoye. Attendez une reponse avant de relancer.';
  end if;

  return new;
end
$function$;

drop trigger if exists zz_chat_enforce_first_contact_limit on public.chat_messages;

create trigger zz_chat_enforce_first_contact_limit
before insert on public.chat_messages
for each row execute function public.chat_enforce_first_contact_limit();

-- A direct-message request must notify the recipient even while
-- chat_members.accepted=false. The recipient accepts by replying.
create or replace function public.chat_push()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  th record;
  r record;
  v_title text;
  v_body text;
  n int;
begin
  if new.is_auto or new.kind = 'system' then return new; end if;
  select kind, title into th from public.chat_threads where id = new.thread_id;
  select count(*) into n from public.chat_members where thread_id = new.thread_id and left_at is null;
  if n > 50 then return new; end if;
  v_body := case new.kind
    when 'text' then left(new.body, 140)
    when 'image' then 'Photo'
    when 'voice' then 'Message vocal'
    when 'video' then 'Vidéo'
    when 'product' then 'Produit partagé'
    when 'location' then 'Position'
    else 'Fichier'
  end;
  v_title := case when th.kind = 'group' then coalesce(th.title, 'Groupe VAlex') else 'Nouveau message sur VAlex' end;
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
      perform public.push_to(r.user_id, v_title, v_body, 'speech_balloon');
    end if;
  end loop;
  return new;
exception when others then
  return new;
end
$function$;

create or replace function public.chat_mark_delivered_until(p_thread uuid, p_message_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if not exists (
    select 1 from public.chat_messages
    where id = p_message_id and thread_id = p_thread
  ) then
    return;
  end if;

  update public.chat_members
  set last_delivered_message_id = greatest(coalesce(last_delivered_message_id, 0), p_message_id)
  where thread_id = p_thread and user_id = auth.uid() and left_at is null;
end
$function$;

create or replace function public.chat_mark_read_until(p_thread uuid, p_message_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if not exists (
    select 1 from public.chat_messages
    where id = p_message_id and thread_id = p_thread
  ) then
    return;
  end if;

  update public.chat_members
  set
    last_delivered_message_id = greatest(coalesce(last_delivered_message_id, 0), p_message_id),
    last_read_message_id = greatest(coalesce(last_read_message_id, 0), p_message_id)
  where thread_id = p_thread and user_id = auth.uid() and left_at is null;
end
$function$;

revoke all on function public.chat_mark_delivered_until(uuid, bigint) from public, anon;
revoke all on function public.chat_mark_read_until(uuid, bigint) from public, anon;
grant execute on function public.chat_mark_delivered_until(uuid, bigint) to authenticated, service_role;
grant execute on function public.chat_mark_read_until(uuid, bigint) to authenticated, service_role;

commit;
) then
        raise exception 'piece jointe invalide';
      end if;
    else
      new.attachment_path := null; new.attachment_mime := null; new.attachment_size_bytes := null;
    end if;
    if new.kind = 'product' and new.product_id is null then raise exception 'produit manquant'; end if;
    if new.kind = 'location' then
      if new.latitude is null or new.longitude is null or new.latitude not between -90 and 90 or new.longitude not between -180 and 180 then raise exception 'position invalide'; end if;
    else
      new.latitude := null; new.longitude := null;
    end if;
    if new.kind <> 'voice' and new.kind <> 'video' then new.duration_ms := null; end if;
    if new.duration_ms is not null and (new.duration_ms < 0 or new.duration_ms > 900000) then raise exception 'duree invalide'; end if;
  end if;
  return new;
end
$function$;

create or replace function public.chat_enforce_first_contact_limit()
returns trigger
language plpgsql
set search_path = public
as $function$
declare
  v_kind text;
  v_first_sender uuid;
begin
  -- Keep the normal RLS/trigger identity checks authoritative.
  if auth.uid() is null or new.sender_id is distinct from auth.uid() then
    return new;
  end if;

  -- An idempotent retry of the same logical send is not a second message.
  if new.client_msg_id is not null and exists (
    select 1
    from public.chat_messages prior
    where prior.thread_id = new.thread_id
      and prior.sender_id = new.sender_id
      and prior.client_msg_id = new.client_msg_id
  ) then
    return new;
  end if;

  select kind into v_kind
  from public.chat_threads
  where id = new.thread_id;

  if v_kind <> 'direct' then
    return new;
  end if;

  select sender_id into v_first_sender
  from public.chat_messages
  where thread_id = new.thread_id
  order by id asc
  limit 1;

  -- The original initiator may send one opening message only. Until the
  -- recipient replies, any subsequent send by that initiator is rejected.
  if v_first_sender = auth.uid() and not exists (
    select 1
    from public.chat_messages reply
    where reply.thread_id = new.thread_id
      and reply.sender_id <> v_first_sender
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Votre premier message a deja ete envoye. Attendez une reponse avant de relancer.';
  end if;

  return new;
end
$function$;

drop trigger if exists zz_chat_enforce_first_contact_limit on public.chat_messages;

create trigger zz_chat_enforce_first_contact_limit
before insert on public.chat_messages
for each row execute function public.chat_enforce_first_contact_limit();

create or replace function public.chat_mark_delivered_until(p_thread uuid, p_message_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if not exists (
    select 1 from public.chat_messages
    where id = p_message_id and thread_id = p_thread
  ) then
    return;
  end if;

  update public.chat_members
  set last_delivered_message_id = greatest(coalesce(last_delivered_message_id, 0), p_message_id)
  where thread_id = p_thread and user_id = auth.uid() and left_at is null;
end
$function$;

create or replace function public.chat_mark_read_until(p_thread uuid, p_message_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or not public.is_chat_member(p_thread) then
    raise exception 'conversation indisponible';
  end if;

  if not exists (
    select 1 from public.chat_messages
    where id = p_message_id and thread_id = p_thread
  ) then
    return;
  end if;

  update public.chat_members
  set
    last_delivered_message_id = greatest(coalesce(last_delivered_message_id, 0), p_message_id),
    last_read_message_id = greatest(coalesce(last_read_message_id, 0), p_message_id)
  where thread_id = p_thread and user_id = auth.uid() and left_at is null;
end
$function$;

revoke all on function public.chat_mark_delivered_until(uuid, bigint) from public, anon;
revoke all on function public.chat_mark_read_until(uuid, bigint) from public, anon;
grant execute on function public.chat_mark_delivered_until(uuid, bigint) to authenticated, service_role;
grant execute on function public.chat_mark_read_until(uuid, bigint) to authenticated, service_role;

commit;
