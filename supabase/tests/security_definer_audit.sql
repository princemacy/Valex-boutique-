-- VAlex SECURITY DEFINER privilege regression checks.
-- Run with: supabase test db
-- This test intentionally checks authorization boundaries, not advisor warning counts:
-- authenticated access is expected for guarded RPCs; public read/telemetry RPCs are allowlisted.

DO $$
DECLARE
  n integer;
BEGIN
  -- Every SECURITY DEFINER function in the exposed public schema must pin search_path.
  SELECT count(*) INTO n
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.prosecdef
    AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
      WHERE cfg LIKE 'search_path=%'
    );
  IF n <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER functions without pinned search_path: %', n;
  END IF;

  -- No admin RPC may be executable by anon (including inherited PUBLIC grants).
  SELECT count(*) INTO n
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.prosecdef
    AND p.proname LIKE 'admin_%'
    AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF n <> 0 THEN
    RAISE EXCEPTION 'Admin SECURITY DEFINER RPCs executable by anon: %', n;
  END IF;

  -- Admin functions exposed to authenticated must enforce the central AAL2 admin guard.
  SELECT count(*) INTO n
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.prosecdef
    AND p.proname LIKE 'admin_%'
    AND p.proname <> 'admin_ai_provider_secret_set'
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND position('is_admin()' IN lower(pg_get_functiondef(p.oid))) = 0
    AND position('require_role(' IN lower(pg_get_functiondef(p.oid))) = 0;
  IF n <> 0 THEN
    RAISE EXCEPTION 'Admin RPCs missing is_admin()/require_role() guard: %', n;
  END IF;

  -- Provider secret writes must remain service-role-only.
  IF has_function_privilege('anon', 'public.admin_ai_provider_secret_set(text,text)'::regprocedure, 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.admin_ai_provider_secret_set(text,text)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.admin_ai_provider_secret_set(text,text)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'AI provider secret setter is not service-role-only';
  END IF;

  -- The public view counter is the only intentional unauthenticated mutator in this reviewed set.
  -- It must retain its per-caller/IP rate-limit call.
  IF position('private.take_limit' IN lower(pg_get_functiondef('public.count_view(uuid)'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Public view counter lost its rate limit';
  END IF;

  -- Seller analytics must enforce its Pro period entitlement in PostgreSQL.
  IF has_function_privilege('anon', 'public.shop_stats(integer)'::regprocedure, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.shop_stats(integer)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'shop_stats execute permissions are too broad or authenticated access is missing';
  END IF;
  IF position('auth.uid() is null' IN lower(pg_get_functiondef('public.shop_stats(integer)'::regprocedure))) = 0
     OR position('d not in (7, 30, 90)' IN lower(pg_get_functiondef('public.shop_stats(integer)'::regprocedure))) = 0
     OR position('d = 90 and not coalesce(pro, false)' IN lower(pg_get_functiondef('public.shop_stats(integer)'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'shop_stats is missing its server-side authentication, period, or Pro guard';
  END IF;

  -- MFA confirmation must be owner-gated.
  IF position('is_owner()' IN lower(pg_get_functiondef('public.staff_confirm_mfa(uuid)'::regprocedure))) = 0 THEN
    RAISE EXCEPTION 'Staff MFA confirmation is missing owner gate';
  END IF;
END
$$;
