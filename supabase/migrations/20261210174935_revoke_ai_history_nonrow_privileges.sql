-- Authenticated users may manage only their own AI history rows through RLS.
-- TRUNCATE bypasses row-level security, so client roles must not hold it.
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.ai_conversations, public.ai_conversation_messages
  FROM authenticated;
