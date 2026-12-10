-- service_state is consumed by the valex-ai Edge Function through its
-- service-role admin client. It is not a public browser RPC.
REVOKE EXECUTE ON FUNCTION public.service_state(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_state(text) TO service_role;
