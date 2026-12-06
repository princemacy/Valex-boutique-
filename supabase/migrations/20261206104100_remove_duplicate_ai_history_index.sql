-- VAlex cleanup: remove the duplicate AI conversation history index.
-- ai_conversation_messages_conversation_created_idx has the same key columns and order.
DROP INDEX IF EXISTS public.ai_conversation_messages_history_idx;
