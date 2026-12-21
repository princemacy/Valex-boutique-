-- Exercise the shop_stats authorization contract on a disposable PostgreSQL database.
\set ON_ERROR_STOP on
BEGIN;

DO $privileges$
BEGIN
  IF has_function_privilege('anon', 'public.shop_stats(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not be able to execute shop_stats';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.shop_stats(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must be able to execute shop_stats';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.shop_stats(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role must be able to execute shop_stats';
  END IF;
END
$privileges$;

SET LOCAL ROLE authenticated;

-- No signed-in subject must be rejected.
SELECT set_config('request.jwt.claim.sub', '', true);
DO $unauthenticated$
BEGIN
  BEGIN
    PERFORM public.shop_stats(30);
    RAISE EXCEPTION 'Unauthenticated shop_stats call unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$unauthenticated$;

-- Non-Pro may use 7 and 30 days, but must not receive a 90-day report.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
DO $non_pro$
DECLARE
  result jsonb;
BEGIN
  result := public.shop_stats(7);
  IF result->>'days' <> '7' OR result->>'pro' <> 'false' THEN
    RAISE EXCEPTION 'Non-Pro 7-day report returned an unexpected payload: %', result;
  END IF;

  result := public.shop_stats(30);
  IF result->>'days' <> '30' OR result->>'pro' <> 'false' THEN
    RAISE EXCEPTION 'Non-Pro 30-day report returned an unexpected payload: %', result;
  END IF;

  BEGIN
    PERFORM public.shop_stats(90);
    RAISE EXCEPTION 'Non-Pro 90-day report unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM public.shop_stats(14);
    RAISE EXCEPTION 'Unsupported 14-day period unexpectedly succeeded';
  EXCEPTION WHEN invalid_parameter_value THEN
    NULL;
  END;
END
$non_pro$;

-- An active Pro subscription may use 90 days and keeps the existing Pro fields.
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
DO $pro$
DECLARE
  result jsonb;
BEGIN
  result := public.shop_stats(90);
  IF result->>'days' <> '90' OR result->>'pro' <> 'true' THEN
    RAISE EXCEPTION 'Pro 90-day report returned an unexpected payload: %', result;
  END IF;
  IF result->'hours' IS NULL OR result->'depts' IS NULL OR result->'repeat' IS NULL OR result->'wants' IS NULL THEN
    RAISE EXCEPTION 'Pro analytics fields were unexpectedly removed: %', result;
  END IF;
END
$pro$;

ROLLBACK;
