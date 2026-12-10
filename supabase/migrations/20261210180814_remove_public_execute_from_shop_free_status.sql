-- shop_free_status is a deliberately public RPC. Keep explicit grants to
-- anon/authenticated/service_role, but do not expose it through PUBLIC.
REVOKE EXECUTE ON FUNCTION public.shop_free_status(uuid) FROM PUBLIC;
