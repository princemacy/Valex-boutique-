\set ON_ERROR_STOP on

DO $retention$
DECLARE
  v_thread uuid;
  v_older_message bigint;
  v_newer_message bigint;
  v_due timestamptz;
  v_claim record;
  v_sender_device uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_bob_device_one uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_bob_device_two uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  v_bob_device_three uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  v_nina_device uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
BEGIN
  INSERT INTO public.chat_threads(kind, created_by, title)
  VALUES ('group', '11111111-1111-4111-8111-111111111111', 'Retention CI')
  RETURNING id INTO v_thread;

  INSERT INTO public.chat_members(thread_id, user_id, joined_at)
  VALUES
    (v_thread, '11111111-1111-4111-8111-111111111111', now()),
    (v_thread, '22222222-2222-4222-8222-222222222222', now()),
    (v_thread, '33333333-3333-4333-8333-333333333333', now());

  -- Register one sender installation, two existing Bob installations, and Nina.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  PERFORM public.chat_register_device(v_thread, v_sender_device);

  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  PERFORM public.chat_register_device(v_thread, v_bob_device_one);
  PERFORM public.chat_register_device(v_thread, v_bob_device_two);

  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  PERFORM public.chat_register_device(v_thread, v_nina_device);

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  INSERT INTO public.chat_messages(thread_id, sender_id, sender_device_id, kind, body)
  VALUES (v_thread, '11111111-1111-4111-8111-111111111111', v_sender_device,
          'text', 'OLDER_PRIVATE_RETENTION_CONTENT')
  RETURNING id INTO v_older_message;

  INSERT INTO public.chat_messages(thread_id, sender_id, sender_device_id, kind, body)
  VALUES (v_thread, '11111111-1111-4111-8111-111111111111', v_sender_device,
          'text', 'NEWER_PRIVATE_RETENTION_CONTENT')
  RETURNING id INTO v_newer_message;

  INSERT INTO public.chat_reports(reporter_id, reported_user_id, message_id, thread_id, reason, details)
  VALUES ('22222222-2222-4222-8222-222222222222',
          '11111111-1111-4111-8111-111111111111',
          v_older_message, v_thread, 'harassment', 'PRIVATE_QUOTED_REPORT_DETAILS');

  IF (SELECT last_text FROM public.chat_threads WHERE id = v_thread) <> 'Nouveau message' THEN
    RAISE EXCEPTION 'Le fil ne doit conserver aucun extrait du message.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.chat_ci_push_events
    WHERE body LIKE '%PRIVATE_RETENTION_CONTENT%'
  ) THEN
    RAISE EXCEPTION 'La notification ne doit pas contenir le texte du message.';
  END IF;

  IF (SELECT count(*) FROM private.chat_message_device_receipts
      WHERE message_id = v_newer_message AND device_role = 'recipient') <> 3 THEN
    RAISE EXCEPTION 'Les appareils connus de chaque destinataire doivent être ciblés séparément.';
  END IF;

  -- Bob's first installation reads the newer message, but his second device
  -- and Nina still need their own local save and read confirmations.
  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[], v_bob_device_one);
  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '22222222-2222-4222-8222-222222222222') <> 0 THEN
    RAISE EXCEPTION 'La lecture du message récent ne doit pas sauter le message ancien non lu.';
  END IF;

  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[], v_bob_device_two);
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[], v_nina_device);

  IF (SELECT purge_after FROM public.chat_messages WHERE id = v_newer_message) IS NOT NULL THEN
    RAISE EXCEPTION 'Le délai ne doit pas démarrer avant la copie locale de l’expéditeur.';
  END IF;

  -- The sender's own device stores its local copy. This is not a recipient read.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message, v_newer_message]::bigint[], v_sender_device);

  SELECT purge_after INTO v_due
  FROM public.chat_messages WHERE id = v_newer_message;
  IF v_due IS NULL THEN
    RAISE EXCEPTION 'Le délai du nouveau message doit démarrer après les accusés de chaque appareil destinataire et la copie locale de l’expéditeur.';
  END IF;
  IF (SELECT purge_after FROM public.chat_messages WHERE id = v_older_message) IS NOT NULL THEN
    RAISE EXCEPTION 'Un message ancien non lu doit rester sur le serveur.';
  END IF;

  -- A third Bob installation registers while the 60-minute grace period is
  -- running. Its new receipt must cancel the pending purge until this device
  -- has also saved and read the message.
  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  PERFORM public.chat_register_device(v_thread, v_bob_device_three);

  IF (SELECT purge_after FROM public.chat_messages WHERE id = v_newer_message) IS NOT NULL THEN
    RAISE EXCEPTION 'Un nouvel appareil doit suspendre la purge avant l’échéance.';
  END IF;

  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[], v_bob_device_three);
  SELECT purge_after INTO v_due
  FROM public.chat_messages WHERE id = v_newer_message;
  IF v_due IS NULL THEN
    RAISE EXCEPTION 'Le délai doit redémarrer après la lecture du nouvel appareil.';
  END IF;

  -- The oldest message remains on the server until every registered recipient
  -- device has independently saved and read it.
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[], v_bob_device_one);
  IF (SELECT purge_after FROM public.chat_messages WHERE id = v_older_message) IS NOT NULL THEN
    RAISE EXCEPTION 'La lecture sur un seul appareil ne doit pas supprimer le message.';
  END IF;

  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[], v_bob_device_two);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[], v_bob_device_three);
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[], v_nina_device);

  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '33333333-3333-4333-8333-333333333333') <> v_newer_message THEN
    RAISE EXCEPTION 'Le curseur de Nina doit avancer après lecture du message ancien.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM private.chat_message_device_receipts
    WHERE message_id = v_older_message
      AND user_id = '11111111-1111-4111-8111-111111111111'
      AND device_role = 'sender'
      AND saved_at IS NOT NULL
      AND read_at IS NULL
  ) THEN
    RAISE EXCEPTION 'La copie locale de l’expéditeur doit être enregistrée sans être comptée comme une lecture.';
  END IF;

  IF (SELECT count(*) FROM private.chat_message_device_receipts
      WHERE message_id = v_older_message
        AND device_role = 'recipient'
        AND saved_at IS NOT NULL
        AND read_at IS NOT NULL) <> 4 THEN
    RAISE EXCEPTION 'Chaque appareil destinataire doit avoir sa propre preuve de sauvegarde locale et de lecture.';
  END IF;

  IF abs(extract(epoch from (
    (SELECT purge_after FROM public.chat_messages WHERE id = v_older_message) -
    (SELECT read_confirmed_at + interval '60 minutes' FROM public.chat_messages WHERE id = v_older_message)
  ))) > 0.01 THEN
    RAISE EXCEPTION 'La date de purge doit être exactement 60 minutes après la dernière lecture confirmée.';
  END IF;

  UPDATE public.chat_messages
  SET purge_after = now() - interval '1 second'
  WHERE id IN (v_older_message, v_newer_message);

  FOR v_claim IN
    SELECT * FROM public.chat_retention_claim_due(10)
    WHERE message_id IN (v_older_message, v_newer_message)
  LOOP
    IF public.chat_retention_finalize(v_claim.message_id, v_claim.claim_token) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Le worker doit pouvoir supprimer une ligne valablement réclamée.';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM public.chat_messages
    WHERE id IN (v_older_message, v_newer_message)
  ) THEN
    RAISE EXCEPTION 'Les messages doivent être supprimés de la base après finalisation.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.chat_reports
    WHERE details IS NOT NULL OR message_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Le signalement ne doit pas conserver le texte libre ni la référence du message purgé.';
  END IF;

  IF (SELECT last_message_id FROM public.chat_threads WHERE id = v_thread) IS NOT NULL
     OR (SELECT last_text FROM public.chat_threads WHERE id = v_thread) IS NOT NULL THEN
    RAISE EXCEPTION 'La boîte de réception ne doit garder aucun pointeur vers les messages supprimés.';
  END IF;

  IF has_table_privilege('authenticated', 'private.chat_message_device_receipts', 'SELECT') THEN
    RAISE EXCEPTION 'Les reçus par appareil ne doivent pas être lisibles directement par un compte authentifié.';
  END IF;
  IF has_table_privilege('authenticated', 'private.chat_devices', 'SELECT') THEN
    RAISE EXCEPTION 'Les appareils enregistrés ne doivent pas être lisibles directement par un compte authentifié.';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.chat_retention_claim_due(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Le worker service_role doit pouvoir réclamer les suppressions.';
  END IF;
  IF has_function_privilege('authenticated', 'public.chat_retention_claim_due(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Un utilisateur authentifié ne doit pas pouvoir réclamer les suppressions.';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.chat_register_device(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Un utilisateur doit pouvoir enregistrer son propre appareil.';
  END IF;
  IF has_function_privilege('anon', 'public.chat_register_device(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Un visiteur anonyme ne doit pas pouvoir enregistrer des appareils.';
  END IF;
END
$retention$;

DO $schedule$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'valex-chat-retention' AND active
  ) THEN
    RAISE EXCEPTION 'Le nettoyage Chat V2 doit être planifié chaque minute.';
  END IF;
END
$schedule$;
