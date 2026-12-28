-- VAlex Chat Calls: provider failover, metering and QG-safe controls.
-- No client can read provider credentials or mutate call/provider tables directly.
-- Live calls are orchestrated by the valex-calls Edge Function using service_role.

begin;

create table if not exists public.call_provider_settings (
  provider_id text primary key check (provider_id in ('cloudflare_realtimekit','livekit','agora','daily')),
  priority smallint not null unique check (priority between 1 and 10),
  enabled boolean not null default true,
  quota_mode text not null check (quota_mode in ('separate_media','combined_media')),
  free_audio_participant_seconds bigint not null default 0 check (free_audio_participant_seconds >= 0),
  free_video_participant_seconds bigint not null default 0 check (free_video_participant_seconds >= 0),
  free_combined_participant_seconds bigint not null default 0 check (free_combined_participant_seconds >= 0),
  free_downstream_bytes bigint not null default 0 check (free_downstream_bytes >= 0),
  safety_percent numeric(5,2) not null default 85 check (safety_percent between 50 and 90),
  paid_calls_enabled boolean not null default false,
  monthly_spend_cap_usd numeric(10,2) not null default 0 check (monthly_spend_cap_usd >= 0),
  updated_at timestamptz not null default now()
);

insert into public.call_provider_settings (
  provider_id, priority, enabled, quota_mode,
  free_audio_participant_seconds, free_video_participant_seconds,
  free_combined_participant_seconds, free_downstream_bytes,
  safety_percent, paid_calls_enabled, monthly_spend_cap_usd
) values
  ('cloudflare_realtimekit', 1, true, 'separate_media', 600000, 600000, 0, 0, 85, false, 0),
  ('livekit', 2, true, 'combined_media', 0, 0, 300000, 50000000000, 85, false, 0),
  ('agora', 3, true, 'combined_media', 0, 0, 600000, 0, 85, false, 0),
  ('daily', 4, false, 'separate_media', 600000, 600000, 0, 0, 85, false, 0)
on conflict (provider_id) do nothing;

create table if not exists public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  call_type text not null check (call_type in ('audio','video')),
  status text not null default 'ringing'
    check (status in ('ringing','accepted','active','switching','ended','declined','missed','failed')),
  provider_id text references public.call_provider_settings(provider_id),
  provider_room_id text,
  provider_room_url text,
  provider_session_version integer not null default 1 check (provider_session_version > 0),
  switch_count smallint not null default 0 check (switch_count between 0 and 10),
  switch_reason text,
  last_error_code text,
  last_accounted_at timestamptz,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  expires_at timestamptz not null default (now() + interval '60 seconds'),
  last_activity_at timestamptz not null default now(),
  check (created_by <> target_user_id)
);

create unique index if not exists call_sessions_one_open_per_thread_uidx
  on public.call_sessions(thread_id)
  where status in ('ringing','accepted','active','switching');

create index if not exists call_sessions_target_incoming_idx
  on public.call_sessions(target_user_id, created_at desc)
  where status = 'ringing';

create index if not exists call_sessions_provider_active_idx
  on public.call_sessions(provider_id, status, last_activity_at desc)
  where status in ('accepted','active','switching');

create table if not exists public.call_participants (
  call_id uuid not null references public.call_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider_participant_id text,
  provider_session_version integer not null default 1,
  connected_at timestamptz,
  last_seen_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (call_id,user_id)
);

create index if not exists call_participants_user_active_idx
  on public.call_participants(user_id,last_seen_at desc)
  where left_at is null;

create table if not exists public.call_usage_monthly (
  provider_id text not null references public.call_provider_settings(provider_id),
  month_start date not null,
  audio_participant_seconds bigint not null default 0 check (audio_participant_seconds >= 0),
  video_participant_seconds bigint not null default 0 check (video_participant_seconds >= 0),
  combined_participant_seconds bigint not null default 0 check (combined_participant_seconds >= 0),
  downstream_bytes bigint not null default 0 check (downstream_bytes >= 0),
  depleted_at timestamptz,
  audio_depleted_at timestamptz,
  video_depleted_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (provider_id,month_start)
);

alter table public.call_provider_settings enable row level security;
alter table public.call_sessions enable row level security;
alter table public.call_participants enable row level security;
alter table public.call_usage_monthly enable row level security;

revoke all on table public.call_provider_settings, public.call_sessions,
  public.call_participants, public.call_usage_monthly from public, anon, authenticated;
grant all on table public.call_provider_settings, public.call_sessions,
  public.call_participants, public.call_usage_monthly to service_role;

comment on table public.call_provider_settings is
  'Configuration d''orchestration des appels. Les clients ne peuvent pas lire directement cette table.';
comment on table public.call_sessions is
  'Sessions de communication. Lecture et écriture exclusivement par la fonction serveur valex-calls.';
comment on table public.call_participants is
  'Participants et battements de présence des appels. Aucun jeton fournisseur n''est persisté.';
comment on table public.call_usage_monthly is
  'Compteurs internes en secondes-participant. Ce sont des estimations conservatrices, pas les compteurs de facturation des fournisseurs.';

create or replace function public.call_service_account_usage(
  p_call_id uuid,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
  v_call public.call_sessions%rowtype;
  v_setting public.call_provider_settings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_active_count integer := 0;
  v_delta bigint := 0;
  v_month date := date_trunc('month', v_now)::date;
  v_audio bigint := 0;
  v_video bigint := 0;
  v_combined bigint := 0;
  v_limit bigint := 0;
  v_used bigint := 0;
  v_depleted boolean := false;
begin
  if p_call_id is null or p_actor_id is null then
    raise exception 'call_actor_required' using errcode = '22023';
  end if;

  select * into v_call
  from public.call_sessions
  where id = p_call_id
  for update;

  if not found then
    raise exception 'call_not_found' using errcode = 'P0002';
  end if;

  if v_call.status not in ('accepted','active','switching') then
    return jsonb_build_object('ok',false,'status',v_call.status,'switch_required',false);
  end if;

  update public.call_participants
  set last_seen_at = v_now,
      connected_at = coalesce(connected_at,v_now),
      left_at = null,
      provider_session_version = v_call.provider_session_version
  where call_id = p_call_id and user_id = p_actor_id;

  if not found then
    raise exception 'call_participant_not_found' using errcode = '42501';
  end if;

  select count(*)::integer into v_active_count
  from public.call_participants
  where call_id = p_call_id
    and left_at is null
    and last_seen_at >= v_now - interval '35 seconds';

  if v_call.status = 'active' and v_call.last_accounted_at is not null
     and v_call.provider_id is not null and v_active_count > 0 then
    v_delta := greatest(0, floor(extract(epoch from (
      least(v_now, v_call.last_accounted_at + interval '35 seconds') - v_call.last_accounted_at
    )))::bigint) * v_active_count;

    if v_delta > 0 then
      insert into public.call_usage_monthly (
        provider_id, month_start, audio_participant_seconds,
        video_participant_seconds, combined_participant_seconds
      ) values (
        v_call.provider_id, v_month,
        case when v_call.call_type = 'audio' then v_delta else 0 end,
        case when v_call.call_type = 'video' then v_delta else 0 end,
        v_delta
      )
      on conflict (provider_id,month_start) do update set
        audio_participant_seconds = public.call_usage_monthly.audio_participant_seconds + excluded.audio_participant_seconds,
        video_participant_seconds = public.call_usage_monthly.video_participant_seconds + excluded.video_participant_seconds,
        combined_participant_seconds = public.call_usage_monthly.combined_participant_seconds + excluded.combined_participant_seconds,
        updated_at = v_now;
    end if;
  end if;

  update public.call_sessions
  set status = case when status = 'accepted' and v_active_count >= 2 then 'active' else status end,
      started_at = case when started_at is null and v_active_count >= 2 then v_now else started_at end,
      last_accounted_at = v_now,
      last_activity_at = v_now
  where id = p_call_id
  returning * into v_call;

  select * into v_setting
  from public.call_provider_settings
  where provider_id = v_call.provider_id;

  if not found then
    return jsonb_build_object('ok',true,'switch_required',true,'reason','provider_config_missing');
  end if;

  select coalesce(audio_participant_seconds,0),
         coalesce(video_participant_seconds,0),
         coalesce(combined_participant_seconds,0),
         coalesce(depleted_at is not null,false)
    into v_audio,v_video,v_combined,v_depleted
  from public.call_usage_monthly
  where provider_id = v_call.provider_id and month_start = v_month;

  if v_setting.quota_mode = 'separate_media' then
    if v_call.call_type = 'audio' then
      v_used := v_audio;
      v_limit := floor(v_setting.free_audio_participant_seconds * v_setting.safety_percent / 100);
    else
      v_used := v_video;
      v_limit := floor(v_setting.free_video_participant_seconds * v_setting.safety_percent / 100);
    end if;
  else
    v_used := v_combined;
    v_limit := floor(v_setting.free_combined_participant_seconds * v_setting.safety_percent / 100);
  end if;

  if v_limit <= 0 or v_used >= v_limit then
    v_depleted := true;
    update public.call_usage_monthly
    set depleted_at = coalesce(depleted_at,v_now), updated_at = v_now
    where provider_id = v_call.provider_id and month_start = v_month;
  end if;

  return jsonb_build_object(
    'ok',true,
    'call_status',v_call.status,
    'active_participants',v_active_count,
    'participant_seconds_added',v_delta,
    'provider_id',v_call.provider_id,
    'provider_depleted',v_depleted,
    'switch_required',v_depleted,
    'used_participant_seconds',v_used,
    'safety_limit_participant_seconds',v_limit,
    'provider_session_version',v_call.provider_session_version
  );
end
$function$;

revoke all on function public.call_service_account_usage(uuid,uuid) from public, anon, authenticated;
grant execute on function public.call_service_account_usage(uuid,uuid) to service_role;

create or replace function public.admin_call_provider_ops(
  p_action text default 'snapshot',
  p_provider_id text default null,
  p_enabled boolean default null,
  p_priority smallint default null,
  p_safety_percent numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
  v_row public.call_provider_settings%rowtype;
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Une session MFA AAL2 est obligatoire pour gérer les fournisseurs d''appels.'
      using errcode = '42501';
  end if;

  if public.is_admin() is not true then
    raise exception 'Accès réservé au QG avec double vérification AAL2.'
      using errcode = '42501';
  end if;

  if p_action = 'update' then
    if p_provider_id is null or p_provider_id not in ('cloudflare_realtimekit','livekit','agora','daily') then
      raise exception 'Fournisseur invalide.' using errcode = '22023';
    end if;
    if p_provider_id = 'daily' and p_enabled is true then
      raise exception 'Daily reste désactivé tant qu''un budget payant distinct n''est pas approuvé.'
        using errcode = '42501';
    end if;
    if p_priority is not null and (p_priority < 1 or p_priority > 10) then
      raise exception 'Priorité invalide.' using errcode = '22023';
    end if;
    if p_safety_percent is not null and (p_safety_percent < 70 or p_safety_percent > 90) then
      raise exception 'Le seuil de sécurité doit rester entre 70 et 90 pour cent.'
        using errcode = '22023';
    end if;

    update public.call_provider_settings
    set enabled = coalesce(p_enabled,enabled),
        priority = coalesce(p_priority,priority),
        safety_percent = coalesce(p_safety_percent,safety_percent),
        paid_calls_enabled = false,
        monthly_spend_cap_usd = 0,
        updated_at = now()
    where provider_id = p_provider_id
    returning * into v_row;

    if not found then raise exception 'Fournisseur introuvable.' using errcode = 'P0002'; end if;
  elsif p_action <> 'snapshot' then
    raise exception 'Action QG inconnue.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'generated_at',now(),
    'month_start',date_trunc('month',now())::date,
    'spending',jsonb_build_object(
      'paid_calls_enabled',false,
      'monthly_spend_cap_usd',0,
      'note','Les appels payants sont bloqués par défaut. Daily reste désactivé.'
    ),
    'providers',coalesce((
      select jsonb_agg(jsonb_build_object(
        'provider_id',s.provider_id,
        'priority',s.priority,
        'enabled',s.enabled,
        'quota_mode',s.quota_mode,
        'free_audio_participant_seconds',s.free_audio_participant_seconds,
        'free_video_participant_seconds',s.free_video_participant_seconds,
        'free_combined_participant_seconds',s.free_combined_participant_seconds,
        'free_downstream_bytes',s.free_downstream_bytes,
        'safety_percent',s.safety_percent,
        'used_audio_participant_seconds',coalesce(u.audio_participant_seconds,0),
        'used_video_participant_seconds',coalesce(u.video_participant_seconds,0),
        'used_combined_participant_seconds',coalesce(u.combined_participant_seconds,0),
        'used_downstream_bytes',coalesce(u.downstream_bytes,0),
        'quota_depleted',coalesce(u.depleted_at is not null,false),
        'depleted_at',u.depleted_at,
        'updated_at',s.updated_at
      ) order by s.priority)
      from public.call_provider_settings s
      left join public.call_usage_monthly u
        on u.provider_id=s.provider_id and u.month_start=date_trunc('month',now())::date
    ),'[]'::jsonb)
  );
end
$function$;

revoke all on function public.admin_call_provider_ops(text,text,boolean,smallint,numeric) from public, anon;
grant execute on function public.admin_call_provider_ops(text,text,boolean,smallint,numeric) to authenticated, service_role;

commit;
