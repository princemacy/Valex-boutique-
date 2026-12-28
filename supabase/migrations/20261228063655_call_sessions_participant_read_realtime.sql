-- Only the caller and callee may read their own call session rows.
-- All inserts, state changes and provider credentials remain behind valex-calls.
ALTER TABLE public.call_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.call_sessions FROM anon, authenticated;
GRANT SELECT ON TABLE public.call_sessions TO authenticated;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'call_sessions'
      AND policyname = 'call_sessions_select_participants'
  ) THEN
    CREATE POLICY call_sessions_select_participants
      ON public.call_sessions
      FOR SELECT
      TO authenticated
      USING (auth.uid() = created_by OR auth.uid() = target_user_id);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'call_sessions'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_sessions;
  END IF;
END;
$migration$;

COMMENT ON POLICY call_sessions_select_participants ON public.call_sessions IS
  'Only the caller and callee can read their own call events; the Edge Function alone creates and updates calls.';
