-- These logs are intentionally written only through their SECURITY DEFINER
-- RPCs, which apply rate limits and, for client errors, redact credentials.
-- Remove permissive direct-insert policies so a future GRANT cannot reopen
-- unvalidated PostgREST writes.
DROP POLICY IF EXISTS "activite: visite" ON public.activity_log;
DROP POLICY IF EXISTS "erreurs: envoyer" ON public.client_errors;
