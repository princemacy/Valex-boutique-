-- Authenticated users may manage only their own AI history rows through RLS.
-- TRUNCATE bypasses row-level security, so it must never be granted to clients.
revoke truncate, references, trigger
  on table public.ai_conversations, public.ai_conversation_messages
  from authenticated;
