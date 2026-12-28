BEGIN;

-- The storefront invokes this buyer-scoped SECURITY DEFINER RPC with the
-- signed-in Supabase session. The function verifies auth.uid() and ownership
-- of every order before creating anything. Keep anonymous access denied.
REVOKE ALL ON FUNCTION public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_place_order_group_v2(jsonb,uuid,text,text,text)
  TO authenticated, service_role;

COMMIT;
