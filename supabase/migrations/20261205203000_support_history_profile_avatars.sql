-- Durable AI support history, private support attachment cleanup,
-- and a separate public profile-avatar bucket.

CREATE OR REPLACE FUNCTION public.support_reply(
  p_ticket uuid,
  p_body text,
  p_attachment text DEFAULT NULL::text,
  p_internal boolean DEFAULT false
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  t record;
  v_id bigint;
  v_staff boolean;
  v_attachment text := nullif(btrim(coalesce(p_attachment, '')), '');
  v_author text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF p_body IS NULL OR length(trim(p_body)) < 1 THEN
    RAISE EXCEPTION 'Message vide.';
  END IF;

  SELECT * INTO t FROM public.support_tickets WHERE id = p_ticket FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable.'; END IF;
  IF NOT public.can_access_ticket(p_ticket) THEN RAISE EXCEPTION 'Acces refuse.'; END IF;

  v_staff := public.is_owner() OR public.is_secretary() OR
             (public.is_moderator() AND t.assigned_to = me);
  IF p_internal AND NOT v_staff THEN
    RAISE EXCEPTION 'Note interne reservee au personnel.';
  END IF;
  IF t.status IN ('resolved', 'closed') AND NOT v_staff THEN
    RAISE EXCEPTION 'Cette demande est close.';
  END IF;

  IF v_attachment IS NOT NULL THEN
    IF length(v_attachment) > 300 THEN
      RAISE EXCEPTION 'Piece jointe invalide.';
    END IF;
    IF v_attachment !~ '^[A-Za-z0-9._/-]+$' THEN
      RAISE EXCEPTION 'Piece jointe invalide.';
    END IF;
    IF position('..' IN v_attachment) > 0 THEN
      RAISE EXCEPTION 'Piece jointe invalide.';
    END IF;
    IF NOT starts_with(v_attachment, p_ticket::text || '/') THEN
      RAISE EXCEPTION 'Piece jointe invalide.';
    END IF;
    IF lower(v_attachment) !~ '[.](jpg|jpeg|png|webp|pdf|txt)$' THEN
      RAISE EXCEPTION 'Format de piece jointe refuse.';
    END IF;
  END IF;

  v_author := CASE WHEN p_internal OR v_staff THEN 'agent' ELSE 'user' END;

  INSERT INTO public.support_messages(
    ticket_id, sender_id, body, attachment_path, is_internal,
    author_kind, language
  ) VALUES (
    p_ticket, me, trim(p_body), v_attachment, p_internal,
    v_author, t.language
  )
  RETURNING id INTO v_id;

  IF NOT p_internal THEN
    IF v_staff THEN
      PERFORM public.notify_user(
        t.requester_id, 'support_reply', 'Reponse a votre demande',
        'Un agent a repondu a votre demande.',
        'support:' || p_ticket::text || ':msg:' || v_id::text,
        jsonb_build_object('ticket_id', p_ticket));
    ELSIF t.assigned_to IS NOT NULL THEN
      PERFORM public.notify_user(
        t.assigned_to, 'support_reply', 'Nouveau message',
        'Le demandeur a repondu a une demande qui vous est attribuee.',
        'support:' || p_ticket::text || ':msg:' || v_id::text,
        jsonb_build_object('ticket_id', p_ticket));
    END IF;
  END IF;

  RETURN v_id;
END
$function$;

-- Persist the assistant conversation before escalation. Only the ticket owner
-- can update their own open AI-support transcript.
CREATE OR REPLACE FUNCTION public.support_ai_save(
  p_ticket uuid,
  p_transcript jsonb,
  p_language text DEFAULT 'fr'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  t record;
  item jsonb;
  v_role text;
  v_content text;
  v_language text;
  v_clean jsonb := '[]'::jsonb;
  v_count integer;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  PERFORM private.take_limit('support_ai_save', 120, interval '10 minutes');

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = me AND is_blocked
  ) THEN
    RAISE EXCEPTION 'Ce compte est bloque.';
  END IF;

  SELECT requester_id, status, escalated_at
    INTO t
  FROM public.support_tickets
  WHERE id = p_ticket
  FOR UPDATE;

  IF t.requester_id IS NULL THEN
    RAISE EXCEPTION 'Demande introuvable.';
  END IF;
  IF t.requester_id <> me THEN
    RAISE EXCEPTION 'Acces refuse.';
  END IF;
  IF t.status IN ('resolved', 'closed') OR t.escalated_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cette conversation a deja ete transmise ou close.';
  END IF;

  IF p_transcript IS NULL OR jsonb_typeof(p_transcript) <> 'array' THEN
    RAISE EXCEPTION 'Transcription invalide.';
  END IF;
  v_count := jsonb_array_length(p_transcript);
  IF v_count < 1 OR v_count > 60 THEN
    RAISE EXCEPTION 'Nombre de messages invalide.';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_transcript) LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'Transcription invalide.';
    END IF;

    v_role := item->>'role';
    v_content := btrim(coalesce(item->>'content', ''));
    IF v_role IS NULL OR v_role NOT IN ('user', 'assistant') THEN
      RAISE EXCEPTION 'Role de transcription invalide.';
    END IF;
    IF length(v_content) < 1 OR length(v_content) > 4000 THEN
      RAISE EXCEPTION 'Message de transcription invalide.';
    END IF;

    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object('role', v_role, 'content', v_content)
    );
  END LOOP;

  v_language := lower(btrim(coalesce(p_language, 'fr')));
  IF v_language NOT IN ('fr', 'ht') THEN
    v_language := 'fr';
  END IF;

  UPDATE public.support_tickets
  SET ai_transcript = v_clean,
      source = 'ai',
      language = v_language,
      last_customer_message_at = now(),
      updated_at = now()
  WHERE id = p_ticket
    AND requester_id = me;

  RETURN p_ticket;
END
$function$;

REVOKE ALL ON FUNCTION public.support_ai_save(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_ai_save(uuid, jsonb, text) TO authenticated;

-- Allow the uploader to remove their own support attachment if sending the
-- corresponding reply fails. Reading remains limited to ticket participants.
DROP POLICY IF EXISTS assistance_delete_own_attachment ON storage.objects;
CREATE POLICY assistance_delete_own_attachment
ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'support-attachments'
  AND public.support_ticket_from_path(name) IS NOT NULL
  AND public.can_access_ticket(public.support_ticket_from_path(name))
  AND split_part(name, '/', 2) = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.support_tickets t
    WHERE t.id = public.support_ticket_from_path(objects.name)
      AND t.status NOT IN ('resolved', 'closed')
  )
);

-- Separate bucket for public profile photos; private identity documents never
-- use this bucket. Upload/delete is restricted to the owner's folder.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-avatars', 'profile-avatars', true, 2097152, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
SET public = true,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/jpeg'];

DROP POLICY IF EXISTS profile_avatars_public_read ON storage.objects;
DROP POLICY IF EXISTS profile_avatars_insert_own ON storage.objects;
DROP POLICY IF EXISTS profile_avatars_delete_own ON storage.objects;

CREATE POLICY profile_avatars_public_read
ON storage.objects
FOR SELECT TO public
USING (bucket_id = 'profile-avatars');

CREATE POLICY profile_avatars_insert_own
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'profile-avatars'
  AND name ~* (
    '^' || auth.uid()::text || '/avatar-[0-9a-f]{32}[.]jpg$'
  )
);

CREATE POLICY profile_avatars_delete_own
ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'profile-avatars'
  AND name ~* (
    '^' || auth.uid()::text || '/avatar-[0-9a-f]{32}[.]jpg$'
  )
);
