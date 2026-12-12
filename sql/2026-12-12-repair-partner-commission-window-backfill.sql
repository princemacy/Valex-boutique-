-- Repair any agreement whose early launch marker was written before the separate commission columns existed.
CREATE OR REPLACE FUNCTION private.sync_shop_partner_commission_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF NEW.status::text = 'approved' AND NEW.launched_at IS NOT NULL THEN
    UPDATE public.seller_partner_agreements a
    SET commission_launch_at = NEW.launched_at,
        commission_starts_at = GREATEST(a.accepted_at, NEW.launched_at),
        commission_ends_at = NEW.launched_at + interval '12 months',
        updated_at = now()
    WHERE a.shop_id = NEW.id
      AND a.status IN ('active','expired','renewed','suspended')
      AND a.revoked_at IS NULL
      AND (a.commission_starts_at IS NULL OR a.commission_ends_at IS NULL);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.sync_shop_partner_commission_window() FROM PUBLIC, anon, authenticated;

UPDATE public.seller_partner_agreements a
SET commission_launch_at = s.launched_at,
    commission_starts_at = GREATEST(a.accepted_at, s.launched_at),
    commission_ends_at = s.launched_at + interval '12 months',
    updated_at = now()
FROM public.shops s
WHERE s.id = a.shop_id
  AND s.launched_at IS NOT NULL
  AND a.status IN ('active','expired','renewed','suspended')
  AND a.revoked_at IS NULL
  AND (a.commission_starts_at IS NULL OR a.commission_ends_at IS NULL);

NOTIFY pgrst, 'reload schema';