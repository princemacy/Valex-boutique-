\set ON_ERROR_STOP on

INSERT INTO public.profiles
  (id, first_name, last_name, username, is_verified, valex_identifier, valex_number, phone, is_blocked)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'Alice', 'Sender', 'alice', true, '487', '110001', '+50911111111', false),
  ('22222222-2222-4222-8222-222222222222', 'Bob', 'Requests', 'bob', false, '487', '220002', '+50922222222', false),
  ('33333333-3333-4333-8333-333333333333', 'Nina', 'Private', 'nina', false, '487', '330003', '+50941234567', false),
  ('44444444-4444-4444-8444-444444444444', 'Hidden', 'Member', 'hidden', false, '487', '440004', '+50944444444', false),
  ('55555555-5555-4555-8555-555555555555', 'Blocked', 'Member', 'blocked', false, '487', '550005', '+50955555555', true),
  ('66666666-6666-4666-8666-666666666666', 'Seller', 'Alpha', 'selleralpha', false, '487', '660006', '+50966666666', false),
  ('77777777-7777-4777-8777-777777777777', 'Seller', 'Beta', 'sellerbeta', false, '487', '770007', '+50977777777', false);

-- Both participants own a distinct VAlex shop: this must not prevent direct messaging.
INSERT INTO public.shops (id, owner_id, name)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '66666666-6666-4666-8666-666666666666', 'Boutique Seller Alpha'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '77777777-7777-4777-8777-777777777777', 'Boutique Seller Beta');

INSERT INTO public.chat_privacy(user_id, who_can_message, show_in_directory)
VALUES
  ('22222222-2222-4222-8222-222222222222', 'requests', true),
  ('33333333-3333-4333-8333-333333333333', 'nobody', true),
  ('44444444-4444-4444-8444-444444444444', 'everyone', false);

SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

DO $search$
DECLARE
  v_count integer;
  v_result record;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('48722');
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'La recherche partielle du numéro VAlex doit trouver exactement Bob ; obtenu %', v_count;
  END IF;

  SELECT * INTO v_result
  FROM public.chat_search_contacts('5094')
  WHERE id = '33333333-3333-4333-8333-333333333333';
  IF v_result.id IS NULL THEN
    RAISE EXCEPTION 'La recherche par préfixe de téléphone doit trouver Nina';
  END IF;
  IF v_result.can_message IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Nina désactive les nouveaux messages : can_message doit être false';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('hidden');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Un profil absent de l''annuaire doit être introuvable';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('%%');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Les jokers SQL ne doivent pas élargir la recherche à tout l''annuaire';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('__');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Le caractère underscore ne doit pas agir comme un joker de recherche';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('blocked');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Un profil bloqué par son compte doit être introuvable';
  END IF;
END
$search$;

DO $seller_seller$
DECLARE
  v_thread uuid;
  v_count integer;
BEGIN
  IF (
    SELECT count(*) FROM public.shops
    WHERE owner_id IN (
      '66666666-6666-4666-8666-666666666666',
      '77777777-7777-4777-8777-777777777777'
    ) AND is_active
  ) <> 2 THEN
    RAISE EXCEPTION 'Le fixture doit représenter deux comptes vendeurs possédant chacun leur boutique';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);

  SELECT count(*) INTO v_count
  FROM public.chat_search_contacts('sellerbeta')
  WHERE id = '77777777-7777-4777-8777-777777777777';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Un vendeur doit pouvoir trouver un autre vendeur dans la recherche de contacts';
  END IF;

  v_thread := public.chat_start_direct('77777777-7777-4777-8777-777777777777');

  IF NOT EXISTS (
    SELECT 1 FROM public.chat_threads
    WHERE id = v_thread AND kind = 'direct'
  ) THEN
    RAISE EXCEPTION 'Deux propriétaires de boutiques doivent pouvoir ouvrir un fil direct';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.chat_members
  WHERE thread_id = v_thread
    AND user_id IN (
      '66666666-6666-4666-8666-666666666666',
      '77777777-7777-4777-8777-777777777777'
    )
    AND left_at IS NULL;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Les deux comptes vendeurs doivent être membres du même fil';
  END IF;

  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
  VALUES (
    v_thread,
    '66666666-6666-4666-8666-666666666666',
    'text',
    'Bonjour, vendeur Beta.',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  );

  PERFORM set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', false);
  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
  VALUES (
    v_thread,
    '77777777-7777-4777-8777-777777777777',
    'text',
    'Bonjour, vendeur Alpha.',
    'ffffffff-ffff-4fff-8fff-ffffffffffff'
  );

  SELECT count(*) INTO v_count
  FROM public.chat_messages
  WHERE thread_id = v_thread
    AND sender_id IN (
      '66666666-6666-4666-8666-666666666666',
      '77777777-7777-4777-8777-777777777777'
    );
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'Les messages doivent être autorisés dans les deux sens entre deux vendeurs';
  END IF;
END
$seller_seller$;

DO $requests$
DECLARE
  v_thread uuid;
  v_recipient_accepted boolean;
  v_rejected boolean := false;
  v_message_id bigint;
BEGIN
  -- The previous seller-to-seller scenario intentionally ended as Seller Beta.
  -- Restore the expected identity explicitly so the tests remain independent.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  v_thread := public.chat_start_direct('22222222-2222-4222-8222-222222222222');

  SELECT accepted INTO v_recipient_accepted
  FROM public.chat_members
  WHERE thread_id = v_thread
    AND user_id = '22222222-2222-4222-8222-222222222222';

  IF v_recipient_accepted IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Une personne ayant choisi Demandes doit recevoir une demande non acceptée';
  END IF;

  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
  VALUES (
    v_thread,
    '11111111-1111-4111-8111-111111111111',
    'text',
    'Premier message',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  )
  RETURNING id INTO v_message_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.chat_ci_push_events
    WHERE user_id = '22222222-2222-4222-8222-222222222222'
  ) THEN
    RAISE EXCEPTION 'Le destinataire doit être averti du premier message même si la demande est en attente';
  END IF;

  BEGIN
    INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
    VALUES (
      v_thread,
      '11111111-1111-4111-8111-111111111111',
      'text',
      'Relance interdite',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    );
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_rejected := true;
  END;

  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Une deuxième relance avant la réponse du destinataire doit être refusée';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
  VALUES (
    v_thread,
    '22222222-2222-4222-8222-222222222222',
    'text',
    'Réponse',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  );

  SELECT accepted INTO v_recipient_accepted
  FROM public.chat_members
  WHERE thread_id = v_thread
    AND user_id = '22222222-2222-4222-8222-222222222222';

  IF v_recipient_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'La réponse doit accepter la conversation';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  INSERT INTO public.chat_messages(thread_id, sender_id, kind, body, client_msg_id)
  VALUES (
    v_thread,
    '11111111-1111-4111-8111-111111111111',
    'text',
    'Réponse après acceptation',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  );

  IF (SELECT count(*) FROM public.chat_messages WHERE thread_id = v_thread) <> 3 THEN
    RAISE EXCEPTION 'Après la réponse du destinataire, les échanges suivants doivent être autorisés';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  BEGIN
    PERFORM public.chat_start_direct('33333333-3333-4333-8333-333333333333');
    RAISE EXCEPTION 'Un profil qui refuse les nouveaux messages ne doit pas accepter un nouveau fil' USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;

  BEGIN
    PERFORM public.chat_start_direct('44444444-4444-4444-8444-444444444444');
    RAISE EXCEPTION 'Un profil caché ne doit pas accepter un nouveau fil' USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;

  BEGIN
    PERFORM public.chat_start_direct('55555555-5555-4555-8555-555555555555');
    RAISE EXCEPTION 'Un profil bloqué ne doit pas accepter un nouveau fil' USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;
  -- A block must also prevent reopening an already existing direct thread.
  INSERT INTO public.chat_blocks (blocker_id, blocked_id)
  VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');

  IF NOT has_function_privilege('authenticated', 'public.chat_is_blocked_in_thread(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Le rôle authenticated doit pouvoir vérifier le blocage dans sa conversation';
  END IF;
  IF has_function_privilege('anon', 'public.chat_is_blocked_in_thread(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Le rôle anon ne doit pas pouvoir vérifier les blocages';
  END IF;
  IF public.chat_is_blocked_in_thread(v_thread, '22222222-2222-4222-8222-222222222222') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Un participant doit pouvoir détecter un blocage dans sa conversation directe';
  END IF;

  BEGIN
    PERFORM public.chat_is_blocked_in_thread(v_thread, '33333333-3333-4333-8333-333333333333');
    RAISE EXCEPTION 'Un participant ne doit pas consulter le statut de blocage d''un compte hors de ce fil'
      USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL;
  END;
  UPDATE public.chat_members
  SET left_at = now()
  WHERE thread_id = v_thread
    AND user_id = '11111111-1111-4111-8111-111111111111';

  BEGIN
    PERFORM public.chat_start_direct('22222222-2222-4222-8222-222222222222');
    RAISE EXCEPTION 'Un fil existant doit rester inaccessible lorsqu un participant bloque l autre'
      USING ERRCODE = 'P0002';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    NULL;
  END;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chat_members
    WHERE thread_id = v_thread
      AND user_id = '11111111-1111-4111-8111-111111111111'
      AND left_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Une tentative de réouverture bloquée ne doit pas réactiver le membre';
  END IF;
END
$requests$;

SELECT
  'Chat V2 migration smoke tests passed' AS result,
  count(*) AS messages_written,
  (SELECT count(*) FROM public.chat_ci_push_events) AS notifications_written
FROM public.chat_messages;
