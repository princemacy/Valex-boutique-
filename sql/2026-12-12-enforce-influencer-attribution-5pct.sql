-- Force every new influencer-shop attribution to the official 5 percent rate.
-- Existing attribution rows are never updated.
CREATE OR REPLACE FUNCTION private.enforce_influencer_attribution_5pct()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  NEW.commission_rate_bps := 500;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.enforce_influencer_attribution_5pct() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS influencer_attribution_5pct_rate_trg ON public.influencer_shop_attributions;
CREATE TRIGGER influencer_attribution_5pct_rate_trg
BEFORE INSERT ON public.influencer_shop_attributions
FOR EACH ROW EXECUTE FUNCTION private.enforce_influencer_attribution_5pct();
