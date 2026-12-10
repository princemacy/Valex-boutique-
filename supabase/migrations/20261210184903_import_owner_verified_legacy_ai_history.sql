-- One-time, owner-verified migration of AI Studio's old device-only conversations.
-- Imported assistant text is display-only (trusted=false) and is never sent back as model context.
CREATE TABLE IF NOT EXISTS private.ai_legacy_imports (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_id text NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, legacy_id)
);
ALTER TABLE private.ai_legacy_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.ai_legacy_imports FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.import_legacy_ai_history(
  p_owner_id uuid,
  p_conversations jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_conversation jsonb;
  v_message jsonb;
  v_legacy_id text;
  v_title text;
  v_new_id uuid;
  v_role text;
  v_content text;
  v_persona text;
  v_imported integer := 0;
  v_total_messages integer := 0;
  v_session_messages integer := 0;
  v_updated timestamptz;
  v_updated_ms numeric;
BEGIN
  IF v_user_id IS NULL OR p_owner_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Authentication owner mismatch' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_conversations) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_conversations) > 5
     OR octet_length(p_conversations::text) > 1000000 THEN
    RAISE EXCEPTION 'Invalid legacy history payload' USING ERRCODE = '22023';
  END IF;

  FOR v_conversation IN SELECT value FROM jsonb_array_elements(p_conversations)
  LOOP
    v_legacy_id := left(coalesce(v_conversation->>'id', ''), 128);
    IF v_legacy_id = '' THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM private.ai_legacy_imports WHERE user_id=v_user_id AND legacy_id=v_legacy_id) THEN CONTINUE; END IF;

    v_title := left(coalesce(nullif(btrim(v_conversation->>'title'), ''), 'Conversation importée'), 80);
    v_updated := now();
    BEGIN
      v_updated_ms := nullif(v_conversation->>'updated', '')::numeric;
      IF v_updated_ms IS NOT NULL AND v_updated_ms >= 946684800000 AND v_updated_ms <= extract(epoch FROM now())*1000 THEN
        v_updated := to_timestamp((v_updated_ms/1000)::double precision);
      END IF;
    EXCEPTION WHEN others THEN
      v_updated := now();
    END;

    INSERT INTO public.ai_conversations(user_id,title,assistant_mode,updated_at)
    VALUES(v_user_id,v_title,'auto',v_updated) RETURNING id INTO v_new_id;
    INSERT INTO private.ai_legacy_imports(user_id,legacy_id,conversation_id) VALUES(v_user_id,v_legacy_id,v_new_id);

    v_session_messages := 0;
    IF jsonb_typeof(v_conversation->'msgs')='array' THEN
      FOR v_message IN SELECT value FROM jsonb_array_elements(v_conversation->'msgs')
      LOOP
        EXIT WHEN v_session_messages>=40 OR v_total_messages>=200;
        v_role := CASE WHEN v_message->>'role'='user' THEN 'user' WHEN v_message->>'role' IN ('ai','assistant') THEN 'assistant' ELSE NULL END;
        v_content := left(coalesce(v_message->>'text',''),4000);
        IF v_role IS NULL OR btrim(v_content)='' THEN CONTINUE; END IF;
        v_persona := CASE WHEN v_message->>'ai' IN ('boutique','vira','ulyss') THEN 'boutique' WHEN v_message->>'ai' IN ('photo','photo_pro') THEN 'photo' ELSE 'acheteur' END;
        INSERT INTO public.ai_conversation_messages(conversation_id,user_id,role,content,metadata)
        VALUES(v_new_id,v_user_id,v_role,v_content,jsonb_build_object('legacy_import',true,'trusted',false,'assistant_persona',v_persona));
        v_session_messages := v_session_messages+1;
        v_total_messages := v_total_messages+1;
      END LOOP;
    END IF;
    v_imported := v_imported+1;
  END LOOP;
  RETURN v_imported;
END;
$function$;

REVOKE ALL ON FUNCTION public.import_legacy_ai_history(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_legacy_ai_history(uuid,jsonb) TO authenticated;
COMMENT ON FUNCTION public.import_legacy_ai_history(uuid,jsonb)
IS 'Imports owner-verified local AI Studio history once; legacy assistant messages are untrusted and excluded from model context.';
