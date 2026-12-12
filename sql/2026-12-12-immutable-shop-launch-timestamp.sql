-- The shop owner can update public.shops, so protect the launch timestamp from client writes.
CREATE OR REPLACE FUNCTION private.stamp_shop_launch_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.launched_at IS NOT NULL THEN
      NEW.launched_at := OLD.launched_at;
    ELSIF NEW.status::text = 'approved' THEN
      NEW.launched_at := COALESCE(NEW.approved_at, now());
    ELSE
      NEW.launched_at := NULL;
    END IF;
  ELSE
    IF NEW.status::text = 'approved' THEN
      NEW.launched_at := COALESCE(NEW.approved_at, now());
    ELSE
      NEW.launched_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.stamp_shop_launch_at() FROM PUBLIC, anon, authenticated;
