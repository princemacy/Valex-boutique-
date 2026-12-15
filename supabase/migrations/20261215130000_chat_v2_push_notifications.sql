-- VAlex Chat v2: notifications in-app and Web Push.
-- Additive trigger: the older order conversation system remains untouched.

CREATE OR REPLACE FUNCTION public.chat_notification_after_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_sender_name text;
  v_body text;
  v_recipient record;
BEGIN
  IF NEW.is_auto IS TRUE
     OR NEW.sender_id IS NULL
     OR NEW.kind = 'system'
     OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(
    NULLIF(BTRIM(p.first_name), ''),
    NULLIF(BTRIM(p.username), ''),
    'Nouveau message'
  )
  INTO v_sender_name
  FROM public.profiles AS p
  WHERE p.id = NEW.sender_id;

  v_sender_name := COALESCE(v_sender_name, 'Nouveau message');

  -- Do not expose private message contents on a device lock screen.
  v_body := CASE NEW.kind
    WHEN 'image' THEN 'Vous a envoyé une photo.'
    WHEN 'video' THEN 'Vous a envoyé une vidéo.'
    WHEN 'voice' THEN 'Vous a envoyé un message vocal.'
    WHEN 'file' THEN 'Vous a envoyé un fichier.'
    WHEN 'product' THEN 'Vous a partagé un produit.'
    WHEN 'location' THEN 'Vous a partagé une position.'
    ELSE 'Vous a envoyé un message.'
  END;

  FOR v_recipient IN
    SELECT m.user_id
    FROM public.chat_members AS m
    WHERE m.thread_id = NEW.thread_id
      AND m.user_id <> NEW.sender_id
      AND m.left_at IS NULL
      AND (m.muted_until IS NULL OR m.muted_until <= pg_catalog.now())
  LOOP
    INSERT INTO public.notifications (
      user_id, kind, title, body, data, dedupe_key, level
    )
    VALUES (
      v_recipient.user_id,
      'chat_message',
      LEFT(v_sender_name, 120),
      v_body,
      pg_catalog.jsonb_build_object(
        'url', '/#/whatsapp/' || NEW.thread_id::text,
        'tag', 'chat-' || NEW.thread_id::text,
        'thread_id', NEW.thread_id::text,
        'message_id', NEW.id::text
      ),
      'chat:' || NEW.id::text || ':' || v_recipient.user_id::text,
      'normal'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.chat_notification_after_message() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_notification_after_message() FROM anon;
REVOKE ALL ON FUNCTION public.chat_notification_after_message() FROM authenticated;

DROP TRIGGER IF EXISTS trg_chat_notification_after_message ON public.chat_messages;

CREATE TRIGGER trg_chat_notification_after_message
AFTER INSERT ON public.chat_messages
FOR EACH ROW
EXECUTE FUNCTION public.chat_notification_after_message();

COMMENT ON FUNCTION public.chat_notification_after_message() IS
  'Creates private in-app and Web Push notifications for active, unmuted members of a chat thread.';
