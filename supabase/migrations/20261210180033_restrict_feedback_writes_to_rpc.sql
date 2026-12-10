-- Feedback must enter through send_feedback(), which validates fields,
-- rate-limits requests and records the authenticated identity.
-- The table-level INSERT grant plus its permissive RLS policy allowed clients
-- to bypass that RPC and submit direct REST inserts.
REVOKE INSERT ON TABLE public.feedback FROM anon, authenticated;

-- Keep the write path RPC-only even if a table INSERT grant is reintroduced
-- later. SECURITY DEFINER send_feedback() runs as the table owner; RLS is not
-- forced on this table, so the RPC remains functional.
DROP POLICY IF EXISTS "avis: tout le monde peut envoyer" ON public.feedback;
