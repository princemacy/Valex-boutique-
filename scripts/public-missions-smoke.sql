-- Schema and privilege checks for the isolated public-missions migration.
DO $$
DECLARE
  t text;
  f text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.influencer_public_missions',
    'public.influencer_public_mission_videos',
    'public.influencer_public_mission_view_snapshots',
    'public.influencer_public_mission_audit'
  ] LOOP
    IF to_regclass(t) IS NULL THEN RAISE EXCEPTION 'Missing public mission table: %', t; END IF;
  END LOOP;

  FOREACH f IN ARRAY ARRAY[
    'public.influencer_public_mission_create(uuid,text,text,text,uuid,bigint,bigint,text[],timestamp with time zone)',
    'public.influencer_public_mission_edit(uuid,text,text,text,uuid,bigint,bigint,text[],timestamp with time zone)',
    'public.influencer_public_mission_publish(uuid)',
    'public.influencer_public_mission_cancel(uuid)',
    'public.influencer_public_mission_submit(uuid,text,text,timestamp with time zone)',
    'public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamp with time zone,text)',
    'public.influencer_public_mission_review(uuid,boolean,bigint,boolean,boolean,timestamp with time zone,text)',
    'public.influencer_public_mission_expire(uuid)',
    'public.influencer_public_mission_moderation_queue()',
    'public.influencer_public_mission_audit_list(uuid)',
    'public.influencer_public_mission_list(integer)',
    'private.influencer_public_mission_resolve_winner(uuid)',
    'private.influencer_public_mission_expire_due(integer)'
  ] LOOP
    IF to_regprocedure(f) IS NULL THEN RAISE EXCEPTION 'Missing public mission function: %', f; END IF;
  END LOOP;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.influencer_public_missions'::regclass) THEN
    RAISE EXCEPTION 'RLS is not enabled on public missions';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.influencer_public_mission_videos'::regclass) THEN
    RAISE EXCEPTION 'RLS is not enabled on mission videos';
  END IF;
  IF has_table_privilege('anon','public.influencer_public_mission_videos','SELECT') THEN
    RAISE EXCEPTION 'Anonymous users must not read mission videos';
  END IF;
  IF has_table_privilege('authenticated','public.influencer_public_mission_videos','INSERT')
     OR has_table_privilege('authenticated','public.influencer_public_missions','UPDATE') THEN
    RAISE EXCEPTION 'Direct authenticated table writes must stay disabled';
  END IF;
  IF has_function_privilege('anon','public.influencer_public_mission_create(uuid,text,text,text,uuid,bigint,bigint,text[],timestamp with time zone)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not create missions';
  END IF;
  IF has_function_privilege('authenticated','public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamp with time zone,text)','EXECUTE')
     OR has_function_privilege('anon','public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamp with time zone,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Only service_role may ingest mission metrics';
  END IF;
  IF has_function_privilege('authenticated','private.influencer_public_mission_expire_due(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must not invoke the scheduled expiry worker';
  END IF;
  IF NOT has_function_privilege('service_role','private.influencer_public_mission_expire_due(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'The backend must be able to invoke scheduled expiry';
  END IF;
  IF NOT has_function_privilege('service_role','public.influencer_public_mission_record_views(uuid,bigint,boolean,boolean,timestamp with time zone,text)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role must be able to ingest mission metrics';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.influencer_public_missions'::regclass
      AND conname='influencer_public_missions_fee_bps_check'
  ) THEN
    RAISE EXCEPTION 'The public mission 5%% commission constraint is missing';
  END IF;
END
$$;
