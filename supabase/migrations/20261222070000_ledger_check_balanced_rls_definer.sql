-- Deferred ledger validation must see both sides of a wallet posting.
-- Client RLS intentionally hides platform clearing accounts from wallet owners.
-- This trigger runs at transaction commit, after SECURITY DEFINER wallet writers
-- return to the authenticated role; INVOKER would see only the buyer-owned line.
CREATE OR REPLACE FUNCTION public.ledger_check_balanced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
SET row_security TO 'off'
AS $function$
DECLARE
  v_sum bigint;
  v_count integer;
BEGIN
  SELECT coalesce(sum(amount_cents), 0), count(*)
    INTO v_sum, v_count
  FROM public.ledger_lines
  WHERE transaction_id = NEW.id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'Ecriture % : au moins deux lignes sont requises.', NEW.id;
  END IF;
  IF v_sum <> 0 THEN
    RAISE EXCEPTION 'Ecriture % desequilibree : somme %.', NEW.id, v_sum;
  END IF;
  RETURN NEW;
END
$function$;

-- Trigger execution is installed on the table; callers must not be able to invoke
-- the internal validator as a public RPC.
REVOKE ALL ON FUNCTION public.ledger_check_balanced() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_check_balanced() TO postgres, service_role;

COMMENT ON FUNCTION public.ledger_check_balanced() IS
  'Deferred ledger integrity check. SECURITY DEFINER with row_security=off is required to inspect both customer and platform clearing lines hidden by client RLS.';
