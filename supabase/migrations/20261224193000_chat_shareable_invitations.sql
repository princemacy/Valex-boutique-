-- VAlex Chat V2: single-use, expiring shareable invitations for direct conversations.
-- Invitation tokens are high-entropy capabilities. Only their SHA-256 hashes are stored.
-- The invitee must authenticate and explicitly accept; existing chat privacy/block rules remain authoritative.

begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.chat_invites (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique
    check (octet_length(token_hash) = 32),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  accepted_by uuid references public.profiles(id) on delete cascade,
  thread_id uuid references public.chat_threads(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint chat_invites_acceptance_pair_check check (
    (accepted_by is null and accepted_at is null)
    or (accepted_by is not null and accepted_at is not null)
  )
);

create index if not exists chat_invites_inviter_created_idx
  on public.chat_invites (inviter_id, created_at desc);

alter table public.chat_invites enable row level security;

-- No client can read or mutate token hashes or invitation state directly.
revoke all on table public.chat_invites from public, anon, authenticated, service_role;

comment on table public.chat_invites is
  'Invitations VAlex vers une conversation directe. Les jetons en clair ne sont jamais stockés; seules leurs empreintes SHA-256 le sont.';
comment on column public.chat_invites.token_hash is
  'Empreinte SHA-256 du jeton aléatoire de 256 bits envoyé dans le lien partageable.';
comment on column public.chat_invites.expires_at is
  'Expiration du lien. Les invitations sont valables sept jours.';
comment on column public.chat_invites.accepted_by is
  'Compte ayant accepté le lien. Une invitation ne peut être acceptée que par un seul compte.';

create or replace function public.chat_invite_create()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, auth, private, extensions, pg_temp
as $function$
declare
  v_inviter uuid := auth.uid();
  v_token text;
  v_expires timestamptz;
begin
  if v_inviter is null then
    raise exception using errcode = '42501', message = 'Connectez-vous pour inviter une personne.';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_inviter
      and not coalesce(p.is_blocked, false)
  ) then
    raise exception using errcode = '42501', message = 'Ce compte ne peut pas créer d’invitation.';
  end if;

  -- Serialize invitation creation so concurrent taps cannot bypass the daily limit.
  perform pg_advisory_xact_lock(hashtextextended('chat_invite_create:' || v_inviter::text, 0));

  if (
    select count(*)
    from public.chat_invites i
    where i.inviter_id = v_inviter
      and i.created_at > now() - interval '24 hours'
  ) >= 20 then
    raise exception using errcode = 'P0001', message = 'Vous avez atteint la limite de 20 invitations par jour.';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_expires := now() + interval '7 days';

  insert into public.chat_invites (token_hash, inviter_id, expires_at)
  values (
    extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'),
    v_inviter,
    v_expires
  );

  return jsonb_build_object(
    'token', v_token,
    'expires_at', v_expires
  );
end
$function$;

create or replace function public.chat_invite_preview(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, private, extensions, pg_temp
as $function$
declare
  v_result jsonb;
begin
  if coalesce(p_token, '') !~* '^[0-9a-f]{64}$' then
    return null;
  end if;

  select jsonb_build_object(
    'display_name',
      coalesce(
        nullif(trim(concat_ws(' ', nullif(p.first_name, ''), nullif(p.last_name, ''))), ''),
        nullif(p.username, ''),
        'Membre VAlex'
      ),
    'username', p.username,
    'avatar_url', p.avatar_url,
    'expires_at', i.expires_at
  )
  into v_result
  from public.chat_invites i
  join public.profiles p on p.id = i.inviter_id
  where i.token_hash = extensions.digest(convert_to(lower(p_token), 'UTF8'), 'sha256')
    and i.expires_at > now()
    and not coalesce(p.is_blocked, false)
    and (i.accepted_by is null or i.accepted_by = auth.uid())
    and (
      auth.uid() is null
      or not public.chat_is_blocked_between(i.inviter_id, auth.uid())
    );

  return v_result;
end
$function$;

create or replace function public.chat_invite_accept(p_token text)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, auth, private, extensions, pg_temp
as $function$
declare
  v_invitee uuid := auth.uid();
  v_invite public.chat_invites%rowtype;
  v_direct_key text;
  v_thread uuid;
begin
  if v_invitee is null then
    raise exception using errcode = '42501', message = 'Connectez-vous pour accepter cette invitation.';
  end if;

  if coalesce(p_token, '') !~* '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'Ce lien d’invitation est invalide.';
  end if;

  select *
  into v_invite
  from public.chat_invites i
  where i.token_hash = extensions.digest(convert_to(lower(p_token), 'UTF8'), 'sha256')
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'Cette invitation est introuvable ou a expiré.';
  end if;

  if v_invite.inviter_id = v_invitee then
    raise exception using errcode = 'P0001', message = 'Vous ne pouvez pas accepter votre propre invitation.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_invite.inviter_id and not coalesce(p.is_blocked, false)
  ) or not exists (
    select 1 from public.profiles p
    where p.id = v_invitee and not coalesce(p.is_blocked, false)
  ) then
    raise exception using errcode = 'P0001', message = 'Cette invitation n’est plus disponible.';
  end if;

  if public.chat_is_blocked_between(v_invite.inviter_id, v_invitee) then
    raise exception using errcode = 'P0001', message = 'Cette conversation n’est pas disponible.';
  end if;

  -- Idempotent retry for the account that already accepted this exact link.
  if v_invite.accepted_by is not null then
    if v_invite.accepted_by = v_invitee and v_invite.thread_id is not null then
      return v_invite.thread_id;
    end if;
    raise exception using errcode = 'P0001', message = 'Cette invitation a déjà été utilisée.';
  end if;

  if v_invite.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'Cette invitation a expiré. Demandez un nouveau lien.';
  end if;

  v_direct_key :=
    least(v_invite.inviter_id::text, v_invitee::text)
    || ':'
    || greatest(v_invite.inviter_id::text, v_invitee::text);

  -- Serialize direct-thread creation and reuse any conversation that already exists.
  perform pg_advisory_xact_lock(hashtextextended(v_direct_key, 0));

  select t.id
  into v_thread
  from public.chat_threads t
  where t.direct_key = v_direct_key;

  if v_thread is null then
    insert into public.chat_threads (kind, created_by, direct_key)
    values ('direct', v_invite.inviter_id, v_direct_key)
    on conflict (direct_key) do update
      set direct_key = excluded.direct_key
    returning id into v_thread;
  end if;

  -- Accept both sides because the invitation itself is the inviter's consent
  -- and the authenticated recipient has now explicitly accepted the invitation.
  insert into public.chat_members (thread_id, user_id, role, accepted)
  values
    (v_thread, v_invite.inviter_id, 'member', true),
    (v_thread, v_invitee, 'member', true)
  on conflict (thread_id, user_id) do update
    set accepted = true,
        left_at = null,
        archived = false;

  update public.chat_invites
  set accepted_by = v_invitee,
      accepted_at = now(),
      thread_id = v_thread
  where id = v_invite.id
    and accepted_by is null;

  return v_thread;
end
$function$;

revoke all on function public.chat_invite_create() from public, anon;
revoke all on function public.chat_invite_preview(text) from public;
revoke all on function public.chat_invite_accept(text) from public, anon;

grant execute on function public.chat_invite_create() to authenticated;
grant execute on function public.chat_invite_preview(text) to anon, authenticated;
grant execute on function public.chat_invite_accept(text) to authenticated;

commit;
