-- VAlex Chat Calls: usage metering hardening and provider diagnostics.
-- No credentials or provider tokens are stored in these tables.

begin;

create table if not exists public.call_provider_events (
  id bigint generated always as identity primary key,
  call_id uuid references public.call_sessions(id) on delete set null,
  provider_id text not null references public.call_provider_settings(provider_id),
  event_type text not null check (event_type in (
    'selected','call_started','participant_joined','provider_failed',
    'provider_switched','provider_chain_exhausted','call_stale_cleaned'
  )),
  reason_code text check (reason_code is null or reason_code ~ '^[a-z0-9_]{1,80}$'),
  created_at timestamptz not null default now()
);


-- A user may participate in only one live/ringing call at a time, even across
-- different direct threads. Advisory locks serialize overlapping attempts.
create or replace function public.call_guard_single_active_participant()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_first uuid := least(new.created_by,new.target_user_id);
  v_second uuid := greatest(new.created_by,new.target_user_id);
begin
  perform pg_advisory_xact_lock(hashtextextended(v_first::text, 641202612));
  perform pg_advisory_xact_lock(hashtextextended(v_second::text, 641202612));

  if new.status in ('ringing','accepted','active','switching') and exists (
    select 1
    from public.call_sessions s
    where s.id is distinct from new.id
      and s.status in ('ringing','accepted','active','switching')
      and (
        new.created_by in (s.created_by,s.target_user_id)
        or new.target_user_id in (s.created_by,s.target_user_id)
      )
  ) then
    raise exception 'Un participant a déjà un appel en cours.'
      using errcode = '23505';
  end if;
  return new;
end
$function$;

drop trigger if exists call_sessions_single_active_participant
  on public.call_sessions;
create trigger call_sessions_single_active_participant
before insert or update of created_by,target_user_id,status
on public.call_sessions
for each row execute function public.call_guard_single_active_participant();

revoke all on function public.call_guard_single_active_participant() from public,anon,authenticated;

create index if not exists call_provider_events_provider_created_idx
  on public.call_provider_events(provider_id, created_at desc);
create index if not exists call_provider_events_call_created_idx
  on public.call_provider_events(call_id, created_at desc)
  where call_id is not null;

alter table public.call_provider_events enable row level security;
revoke all on table public.call_provider_events from public, anon, authenticated;
grant all on table public.call_provider_events to service_role;
grant usage, select on sequence public.call_provider_events_id_seq to service_role;

alter table public.call_usage_monthly
  add column if not exists audio_depleted_at timestamptz,
  add column if not exists video_depleted_at timestamptz;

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
  v_global_depleted boolean := false;
  v_audio_depleted boolean := false;
  v_video_depleted boolean := false;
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
      left_at = null
  where call_id = p_call_id
    and user_id = p_actor_id
    and provider_session_version = v_call.provider_session_version;

  if not found then
    raise exception 'call_participant_not_found' using errcode = '42501';
  end if;

  select count(*)::integer into v_active_count
  from public.call_participants
  where call_id = p_call_id
    and provider_session_version = v_call.provider_session_version
    and left_at is null
    and last_seen_at >= v_now - interval '35 seconds';

  -- Calls are strictly one-to-one. Once active, use two participant-seconds
  -- per elapsed wall-clock second, even if one client's heartbeat is late.
  -- This intentionally overcounts short network gaps rather than risking an
  -- understated meter that could open paid overage on a provider.
  if v_call.status = 'active' and v_call.last_accounted_at is not null then
    -- Account the full elapsed interval. The meter is deliberately
    -- conservative when a participant disappears from the heartbeat stream:
    -- overcounting a short disconnect is safer than allowing provider usage
    -- to run past a free allowance because background tabs throttled timers.
    v_delta := greatest(0, floor(extract(epoch from (
      v_now - v_call.last_accounted_at
    )))::bigint) * 2;

    if v_delta > 0 then
      insert into public.call_usage_monthly (
        provider_id, month_start, audio_participant_seconds,
        video_participant_seconds, combined_participant_seconds,
        downstream_bytes
      ) values (
        v_call.provider_id, v_month,
        case when v_call.call_type = 'audio' then v_delta else 0 end,
        case when v_call.call_type = 'video' then v_delta else 0 end,
        v_delta,
        case
          when v_call.provider_id = 'livekit' and v_call.call_type = 'video' then v_delta * 312500
          when v_call.provider_id = 'livekit' and v_call.call_type = 'audio' then v_delta * 8000
          else 0
        end
      )
      on conflict (provider_id,month_start) do update set
        audio_participant_seconds = public.call_usage_monthly.audio_participant_seconds + excluded.audio_participant_seconds,
        video_participant_seconds = public.call_usage_monthly.video_participant_seconds + excluded.video_participant_seconds,
        combined_participant_seconds = public.call_usage_monthly.combined_participant_seconds + excluded.combined_participant_seconds,
        downstream_bytes = public.call_usage_monthly.downstream_bytes + excluded.downstream_bytes,
        updated_at = v_now;
    end if;
  end if;

  update public.call_sessions
  set status = case
        when status in ('accepted','switching') and v_active_count >= 2 then 'active'
        else status
      end,
      started_at = case when started_at is null and v_active_count >= 2 then v_now else started_at end,
      last_accounted_at = case when status = 'active' or v_active_count >= 2 then v_now else last_accounted_at end,
      last_activity_at = v_now,
      expires_at = case when v_active_count >= 2 then v_now + interval '30 minutes' else expires_at end
  where id = p_call_id
  returning * into v_call;

  select * into v_setting
  from public.call_provider_settings
  where provider_id = v_call.provider_id;

  if not found then
    return jsonb_build_object('ok',true,'switch_required',true,'reason','provider_config_missing');
  end if;

  select
    coalesce(max(audio_participant_seconds),0),
    coalesce(max(video_participant_seconds),0),
    coalesce(max(combined_participant_seconds),0),
    coalesce(bool_or(depleted_at is not null),false),
    coalesce(bool_or(audio_depleted_at is not null),false),
    coalesce(bool_or(video_depleted_at is not null),false)
  into v_audio,v_video,v_combined,v_global_depleted,v_audio_depleted,v_video_depleted
  from public.call_usage_monthly
  where provider_id = v_call.provider_id and month_start = v_month;

  if v_setting.quota_mode = 'separate_media' then
    if v_call.call_type = 'audio' then
      v_used := v_audio;
      v_limit := floor(v_setting.free_audio_participant_seconds * v_setting.safety_percent / 100);
      v_depleted := v_audio_depleted;
    else
      v_used := v_video;
      v_limit := floor(v_setting.free_video_participant_seconds * v_setting.safety_percent / 100);
      v_depleted := v_video_depleted;
    end if;
    -- A provider-wide depletion marker is reserved for shared limits such as
    -- downstream data. It must not couple separate audio/video minute pools.
    if v_setting.free_downstream_bytes > 0 then
      v_depleted := v_depleted or v_global_depleted;
    end if;
  else
    v_used := v_combined;
    v_limit := floor(v_setting.free_combined_participant_seconds * v_setting.safety_percent / 100);
    v_depleted := v_global_depleted;
  end if;

  if v_setting.free_downstream_bytes > 0 then
    v_global_depleted := v_global_depleted or (
      coalesce((
        select downstream_bytes from public.call_usage_monthly
        where provider_id = v_call.provider_id and month_start = v_month
      ),0) >= floor(v_setting.free_downstream_bytes * v_setting.safety_percent / 100)
    );
    if v_global_depleted then
      update public.call_usage_monthly
      set depleted_at = coalesce(depleted_at,v_now), updated_at = v_now
      where provider_id = v_call.provider_id and month_start = v_month;
      v_depleted := true;
    end if;
  end if;

  if v_limit <= 0 or v_used >= v_limit then
    v_depleted := true;
    if v_setting.quota_mode = 'separate_media' and v_call.call_type = 'audio' then
      update public.call_usage_monthly
      set audio_depleted_at = coalesce(audio_depleted_at,v_now), updated_at = v_now
      where provider_id = v_call.provider_id and month_start = v_month;
    elsif v_setting.quota_mode = 'separate_media' and v_call.call_type = 'video' then
      update public.call_usage_monthly
      set video_depleted_at = coalesce(video_depleted_at,v_now), updated_at = v_now
      where provider_id = v_call.provider_id and month_start = v_month;
    else
      update public.call_usage_monthly
      set depleted_at = coalesce(depleted_at,v_now), updated_at = v_now
      where provider_id = v_call.provider_id and month_start = v_month;
    end if;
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
  v_current_priority smallint;
  v_conflicting_provider text;
  v_temporary_priority smallint;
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

    if p_priority is not null then
      select priority into v_current_priority
      from public.call_provider_settings
      where provider_id = p_provider_id;
      if NOT FOUND then raise exception 'Fournisseur introuvable.' using errcode = 'P0002'; end if;

      if p_priority <> v_current_priority then
        select provider_id into v_conflicting_provider
        from public.call_provider_settings
        where priority = p_priority and provider_id <> p_provider_id;

        if v_conflicting_provider is not null then
          select n::smallint into v_temporary_priority
          from generate_series(1,10) as n
          where not exists (
            select 1 from public.call_provider_settings s where s.priority = n
          )
          order by n
          limit 1;
          if v_temporary_priority is null then
            raise exception 'Aucune priorité temporaire disponible.' using errcode = '22023';
          end if;

          -- The UNIQUE(priority) constraint is immediate. Move the selected
          -- provider to a free slot, swap the conflicting provider, then set
          -- the selected provider to its requested priority.
          update public.call_provider_settings
          set priority = v_temporary_priority, updated_at = now()
          where provider_id = p_provider_id;
          update public.call_provider_settings
          set priority = v_current_priority, updated_at = now()
          where provider_id = v_conflicting_provider;
        end if;
      end if;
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
    'totals',jsonb_build_object(
      'switches',coalesce((select count(*) from public.call_provider_events where event_type='provider_switched' and created_at >= date_trunc('month',now())),0),
      'provider_failures',coalesce((select count(*) from public.call_provider_events where event_type='provider_failed' and created_at >= date_trunc('month',now())),0),
      'calls_started',coalesce((select count(*) from public.call_provider_events where event_type='call_started' and created_at >= date_trunc('month',now())),0),
      'stale_calls_closed',coalesce((select count(*) from public.call_provider_events where event_type='call_stale_cleaned' and created_at >= date_trunc('month',now())),0)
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
        'audio_quota_depleted',coalesce(u.audio_depleted_at is not null,false),
        'video_quota_depleted',coalesce(u.video_depleted_at is not null,false),
        'quota_depleted',(
          coalesce(u.depleted_at is not null,false)
          or coalesce(u.audio_depleted_at is not null,false)
          or coalesce(u.video_depleted_at is not null,false)
        ),
        'depleted_at',u.depleted_at,
        'provider_failures',(
          select count(*) from public.call_provider_events e
          where e.provider_id=s.provider_id and e.event_type='provider_failed'
            and e.created_at >= date_trunc('month',now())
        ),
        'provider_switches',(
          select count(*) from public.call_provider_events e
          where e.provider_id=s.provider_id and e.event_type='provider_switched'
            and e.created_at >= date_trunc('month',now())
        ),
        'updated_at',s.updated_at
      ) order by s.priority)
      from public.call_provider_settings s
      left join public.call_usage_monthly u
        on u.provider_id=s.provider_id and u.month_start=date_trunc('month',now())::date
    ),'[]'::jsonb),
    'recent_events',coalesce((
      select jsonb_agg(to_jsonb(e) order by e.created_at desc)
      from (
        select id,call_id,provider_id,event_type,reason_code,created_at
        from public.call_provider_events
        order by created_at desc limit 50
      ) e
    ),'[]'::jsonb)
  );
end
$function$;

revoke all on function public.admin_call_provider_ops(text,text,boolean,smallint,numeric) from public, anon;
grant execute on function public.admin_call_provider_ops(text,text,boolean,smallint,numeric) to authenticated, service_role;

commit;
