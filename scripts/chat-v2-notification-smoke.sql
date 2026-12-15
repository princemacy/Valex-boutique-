-- Functional smoke test for Chat v2 message notification creation.
INSERT INTO public.profiles (id, first_name, username) VALUES
  ('00000000-0000-0000-0000-000000000001', 'Expediteur', 'sender'),
  ('00000000-0000-0000-0000-000000000002', 'Destinataire', 'recipient'),
  ('00000000-0000-0000-0000-000000000003', 'Silencieux', 'muted'),
  ('00000000-0000-0000-0000-000000000004', 'Parti', 'left');

INSERT INTO public.chat_members (thread_id, user_id, muted_until, left_at) VALUES
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', NULL, NULL),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', NULL, NULL),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', now() + interval '1 day', NULL),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', NULL, now());

INSERT INTO public.chat_messages (thread_id, sender_id, kind, body)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'text',
  'Texte confidentiel qui ne doit pas apparaître sur un écran verrouillé'
);

DO $$
DECLARE
  v_count integer;
  v_body text;
  v_title text;
  v_url text;
BEGIN
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Expected one notification for the active recipient; got %', v_count; END IF;

  SELECT body, title, data->>'url'
    INTO v_body, v_title, v_url
  FROM public.notifications
  LIMIT 1;

  IF v_body <> 'Vous a envoyé un message.' THEN RAISE EXCEPTION 'Private message content leaked or body incorrect: %', v_body; END IF;
  IF v_title <> 'Expediteur' THEN RAISE EXCEPTION 'Sender title incorrect: %', v_title; END IF;
  IF v_url <> '/#/whatsapp/10000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'Chat route incorrect: %', v_url; END IF;
  IF EXISTS (SELECT 1 FROM public.notifications WHERE user_id IN (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000004'
  )) THEN RAISE EXCEPTION 'Sender, muted member or removed member received a notification'; END IF;
END $$;

-- Media notifications use a generic label, not a file URL or private path.
INSERT INTO public.chat_messages (thread_id, sender_id, kind, body)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'image',
  ''
);

DO $$
DECLARE v_count integer; v_body text;
BEGIN
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 2 THEN RAISE EXCEPTION 'Image notification missing'; END IF;
  SELECT body INTO v_body FROM public.notifications WHERE kind='chat_message' AND body='Vous a envoyé une photo.' LIMIT 1;
  IF v_body IS DISTINCT FROM 'Vous a envoyé une photo.' THEN RAISE EXCEPTION 'Image notification label incorrect'; END IF;
END $$;

-- Automated/system/deleted messages are intentionally silent.
INSERT INTO public.chat_messages (thread_id, sender_id, kind, body, is_auto)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'text', 'Automatique', true
);
INSERT INTO public.chat_messages (thread_id, sender_id, kind, body)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'system', 'Message système'
);
INSERT INTO public.chat_messages (thread_id, sender_id, kind, body, deleted_at)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'text', 'Déjà supprimé', now()
);

-- A muted member in another thread does not receive a notification.
INSERT INTO public.chat_members (thread_id, user_id, muted_until, left_at) VALUES
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', NULL, NULL),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', now() + interval '1 day', NULL);
INSERT INTO public.chat_messages (thread_id, sender_id, kind, body)
VALUES (
  '10000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000001',
  'text', 'Notification muette'
);

DO $$
DECLARE v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.notifications;
  IF v_count <> 2 THEN RAISE EXCEPTION 'Unexpected notification for muted, system, automated or deleted message'; END IF;
END $$;

SELECT 'chat_v2_notification_smoke_passed' AS result;
