-- Keep AI-only support conversations in the customer's history without
-- creating a human-agent queue item or sending a misleading "agent will help"
-- notification. Escalation promotes the same ticket into the human queue.

CREATE OR REPLACE FUNCTION public.support_ai_open(
  p_subject text,
  p_category text DEFAULT 'other',
  p_language text DEFAULT 'fr'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid := auth.uid();
  v_id uuid;
  v_subject text;
  v_category text;
  v_language text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  PERFORM private.take_limit('support_ai_open', 20, interval '10 minutes');

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = me AND is_blocked) THEN
    RAISE EXCEPTION 'Ce compte est bloque.';
  END IF;

  v_subject := btrim(coalesce(p_subject, ''));
  IF length(v_subject) < 3 OR length(v_subject) > 160 THEN
    RAISE EXCEPTION 'Sujet invalide.';
  END IF;

  v_category := lower(btrim(coalesce(p_category, 'other')));
  IF v_category NOT IN ('account', 'order', 'payment', 'delivery', 'ad', 'other') THEN
    RAISE EXCEPTION 'Categorie inconnue.';
  END IF;

  v_language := lower(btrim(coalesce(p_language, 'fr')));
  IF v_language NOT IN ('fr', 'ht') THEN v_language := 'fr'; END IF;

  INSERT INTO public.support_tickets(
    requester_id, subject, category, source, language
  ) VALUES (
    me, v_subject, v_category, 'ai', v_language
  )
  RETURNING id INTO v_id;

  -- No staff notification and no queue assignment: this is a saved AI session,
  -- not yet a request for a human agent.
  RETURN v_id;
END
$function$;

REVOKE ALL ON FUNCTION public.support_ai_open(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_ai_open(text, text, text) TO authenticated;

-- Only AI-created, not-yet-escalated tickets may save an AI transcript.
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
  v_has_user boolean := false;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  PERFORM private.take_limit('support_ai_save', 120, interval '10 minutes');

  IF EXISTS (
    SELECT 1 FROM public.profiles WHERE id = me AND is_blocked
  ) THEN
    RAISE EXCEPTION 'Ce compte est bloque.';
  END IF;

  SELECT requester_id, status, escalated_at, source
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
  IF t.source IS DISTINCT FROM 'ai' THEN
    RAISE EXCEPTION 'Cette demande ne vient pas de l assistant.';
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

    IF v_role = 'user' THEN v_has_user := true; END IF;
    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object('role', v_role, 'content', v_content)
    );
  END LOOP;

  IF NOT v_has_user THEN
    RAISE EXCEPTION 'La transcription ne contient aucun message utilisateur.';
  END IF;

  v_language := lower(btrim(coalesce(p_language, 'fr')));
  IF v_language NOT IN ('fr', 'ht') THEN v_language := 'fr'; END IF;

  UPDATE public.support_tickets
  SET ai_transcript = v_clean,
      source = 'ai',
      language = v_language,
      last_customer_message_at = now(),
      updated_at = now()
  WHERE id = p_ticket
    AND requester_id = me
    AND source = 'ai'
    AND escalated_at IS NULL;

  RETURN p_ticket;
END
$function$;

REVOKE ALL ON FUNCTION public.support_ai_save(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_ai_save(uuid, jsonb, text) TO authenticated;

-- Escalated AI conversations enter the human queue; un-escalated sessions do not.
CREATE OR REPLACE FUNCTION public.support_queue(p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid;
  v_rows jsonb;
BEGIN
  v_me := public.require_role(ARRAY['admin', 'owner', 'secretary'], true);

  SELECT coalesce(
    jsonb_agg(to_jsonb(x) ORDER BY x.priority_rank DESC,
      x.escalated_at ASC NULLS LAST, x.created_at ASC),
    '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      t.id, t.subject, t.category, t.status, t.priority, t.language, t.source,
      t.created_at, t.updated_at, t.escalated_at, t.first_response_at,
      t.sla_due_at, t.assigned_to,
      coalesce(
        nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
        'Client') AS requester_name,
      (
        SELECT count(*) FROM public.support_messages m
        WHERE m.ticket_id = t.id AND NOT m.is_internal
      ) + CASE
        WHEN jsonb_typeof(t.ai_transcript) = 'array'
          THEN jsonb_array_length(t.ai_transcript)
        ELSE 0
      END AS message_count,
      greatest(
        coalesce((
          SELECT max(m.created_at) FROM public.support_messages m
          WHERE m.ticket_id = t.id AND NOT m.is_internal
        ), t.created_at),
        t.updated_at
      ) AS last_message_at,
      CASE t.priority
        WHEN 'urgent' THEN 4
        WHEN 'high' THEN 3
        WHEN 'normal' THEN 2
        ELSE 1
      END AS priority_rank
    FROM public.support_tickets t
    LEFT JOIN public.profiles p ON p.id = t.requester_id
    WHERE t.status IN ('open', 'in_progress')
      AND (coalesce(t.source, 'user') <> 'ai' OR t.escalated_at IS NOT NULL)
    ORDER BY priority_rank DESC, t.escalated_at ASC NULLS LAST, t.created_at ASC
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
  ) x;

  RETURN jsonb_build_object('generated_at', now(), 'tickets', v_rows);
END
$function$;

REVOKE ALL ON FUNCTION public.support_queue(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.support_queue(integer) TO authenticated;
