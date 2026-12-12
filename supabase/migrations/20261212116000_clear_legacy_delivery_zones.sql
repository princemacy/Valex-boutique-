UPDATE public.shop_delivery SET zones=NULL WHERE zones IS NOT NULL;
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.shop_delivery'::regclass AND conname='shop_delivery_no_department_zones') THEN
  ALTER TABLE public.shop_delivery ADD CONSTRAINT shop_delivery_no_department_zones CHECK(zones IS NULL);
 END IF;
END $$;
