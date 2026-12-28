\set ON_ERROR_STOP on

DO $retention$
DECLARE
  v_thread uuid;
  v_older_message bigint;
  v_newer_message bigint;
  v_due timestamptz;
  v_claim record;
BEGIN
  INSERT INTO public.chat_threads(kind, created_by, title)
  VALUES ('group', '11111111-1111-4111-8111-111111111111', 'Retention CI')
  RETURNING id INTO v_thread;

  INSERT INTO public.chat_members(thread_id, user_id, joined_at)
  VALUES
    (v_thread, '11111111-1111-4111-8111-111111111111', now()),
    (v_thread, '22222222-2222-4222-8222-222222222222', now()),
    (v_thread, '33333333-3333-4333-8333-333333333333', now());

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body)
  VALUES (v_thread, '11111111-1111-4111-8111-111111111111', 'text', 'OLDER_PRIVATE_RETENTION_CONTENT')
  RETURNING id INTO v_older_message;

  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body)
  VALUES (v_thread, '11111111-1111-4111-8111-111111111111', 'text', 'NEWER_PRIVATE_RETENTION_CONTENT')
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

  -- Bob reads only the newer bubble first. The older bubble must stay unread,
  -- and the read cursor must not jump over it.
  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[]);

  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '22222222-2222-4222-8222-222222222222') <> 0 THEN
    RAISE EXCEPTION 'La lecture du message récent ne doit pas sauter le message ancien non lu.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.chat_messages
    WHERE id IN (v_older_message, v_newer_message) AND purge_after IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Le délai ne doit pas démarrer avant la confirmation de tous les destinataires.';
  END IF;

  -- Nina also reads only the newer message. Its own 60-minute timer may start,
  -- even though the older message remains unread.
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_newer_message]::bigint[]);

  SELECT purge_after INTO v_due
  FROM public.chat_messages WHERE id = v_newer_message;
  IF v_due IS NOT NULL THEN
    RAISE EXCEPTION 'La lecture des destinataires ne suffit pas : la copie locale de l’expéditeur doit aussi être confirmée.';
  END IF;

  -- The sender has a local copy as well. This acknowledgement records storage,
  -- not a recipient read, so it must not change the 60-minute read timestamp.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message, v_newer_message]::bigint[]);

  SELECT purge_after INTO v_due
  FROM public.chat_messages WHERE id = v_newer_message;
  IF v_due IS NULL THEN
    RAISE EXCEPTION 'Le délai du message récent doit démarrer après les lectures et la copie locale de l’expéditeur.';
  END IF;
  IF (SELECT purge_after FROM public.chat_messages WHERE id = v_older_message) IS NOT NULL THEN
    RAISE EXCEPTION 'Un message ancien non lu doit rester sur le serveur.';
  END IF;
  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '33333333-3333-4333-8333-333333333333') <> 0 THEN
    RAISE EXCEPTION 'Le curseur de Nina ne doit pas sauter le message ancien non lu.';
  END IF;

  -- Reading the older message later must advance through the already-read newer
  -- message, for both recipients, and start the older message timer.
  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[]);
  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '22222222-2222-4222-8222-222222222222') <> v_newer_message THEN
    RAISE EXCEPTION 'Le curseur doit avancer sur les messages plus récents déjà lus après le comblement du trou.';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  PERFORM public.chat_confirm_local_read(v_thread, ARRAY[v_older_message]::bigint[]);
  IF (SELECT last_read_message_id FROM public.chat_members
      WHERE thread_id = v_thread AND user_id = '33333333-3333-4333-8333-333333333333') <> v_newer_message THEN
    RAISE EXCEPTION 'Le curseur de Nina doit avancer après lecture de son message ancien.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.chat_message_local_saves
    WHERE message_id = v_older_message
      AND user_id = '11111111-1111-4111-8111-111111111111'
      AND saved_at IS NOT NULL
      AND read_at IS NULL
  ) THEN
    RAISE EXCEPTION 'La copie locale de l’expéditeur doit être conservée sans la compter comme une lecture destinataire.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.chat_message_local_saves
    WHERE message_id = v_older_message
      AND user_id = '22222222-2222-4222-8222-222222222222'
      AND read_at IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM public.chat_message_local_saves
    WHERE message_id = v_older_message
      AND user_id = '33333333-3333-4333-8333-333333333333'
      AND read_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Chaque destinataire doit avoir une preuve de sauvegarde locale et lecture.';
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
    WHERE details IS NOT NULL
       OR message_id IS NOT NULL
       
  ) THEN
    RAISE EXCEPTION 'Le signalement ne doit pas conserver le texte libre ni les références du message purgé.';
  END IF;

  IF (SELECT last_message_id FROM public.chat_threads WHERE id = v_thread) IS NOT NULL
     OR (SELECT last_text FROM public.chat_threads WHERE id = v_thread) IS NOT NULL THEN
    RAISE EXCEPTION 'La boîte de réception ne doit garder aucun pointeur vers les messages supprimés.';
  END IF;

  IF has_table_privilege('authenticated', 'public.chat_message_local_saves', 'SELECT') THEN
    RAISE EXCEPTION 'Les reçus de cache local ne doivent pas être lisibles directement par un compte authentifié.';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.chat_retention_claim_due(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Le worker service_role doit pouvoir réclamer les suppressions.';
  END IF;
  IF has_function_privilege('authenticated', 'public.chat_retention_claim_due(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Un utilisateur authentifié ne doit pas pouvoir réclamer les suppressions.';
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
