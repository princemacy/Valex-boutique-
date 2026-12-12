CREATE OR REPLACE FUNCTION public.assert_product_shipping_fee_cap(p_product uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE
  p record;
  v_min_price bigint;
  d record;
BEGIN
  SELECT id,shop_id,status,base_price_cents,ship_mode,ship_fee_cents
    INTO p FROM public.products WHERE id=p_product;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT min(price_cents) INTO v_min_price
    FROM public.product_variants
   WHERE product_id=p_product AND price_cents>0;
  v_min_price:=coalesce(v_min_price,p.base_price_cents);

  IF p.ship_mode='fee' THEN
    IF coalesce(p.ship_fee_cents,0)<=0 THEN
      RAISE EXCEPTION 'Les frais de livraison de cet article doivent être positifs.';
    END IF;
    IF coalesce(p.ship_fee_cents,0)>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais de livraison ne peuvent pas dépasser 20%% du prix unitaire le plus bas.';
    END IF;
  END IF;

  IF p.status::text='published' AND p.ship_mode IS NULL THEN
    SELECT mode,fee_cents INTO d FROM public.shop_delivery WHERE shop_id=p.shop_id;
    IF FOUND AND d.mode='separate' AND coalesce(d.fee_cents,0)>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais habituels de la boutique dépassent 20%% du prix de cet article.';
    END IF;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_product_shipping_fee_cap_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
BEGIN
  PERFORM public.assert_product_shipping_fee_cap(NEW.id);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_variant_shipping_fee_cap_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
BEGIN
  PERFORM public.assert_product_shipping_fee_cap(NEW.product_id);
  IF TG_OP='UPDATE' AND OLD.product_id IS DISTINCT FROM NEW.product_id THEN
    PERFORM public.assert_product_shipping_fee_cap(OLD.product_id);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_shop_delivery_fee_cap_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $function$
DECLARE v_min_price bigint;
BEGIN
  IF NEW.mode='separate' AND coalesce(NEW.fee_cents,0)>0 THEN
    SELECT min(coalesce(v.min_price,p.base_price_cents)) INTO v_min_price
      FROM public.products p
      LEFT JOIN LATERAL (
        SELECT min(price_cents) AS min_price
          FROM public.product_variants
         WHERE product_id=p.id AND price_cents>0
      ) v ON true
     WHERE p.shop_id=NEW.shop_id AND p.status::text='published' AND p.ship_mode IS NULL;
    IF v_min_price IS NOT NULL AND NEW.fee_cents>floor(v_min_price::numeric*0.20) THEN
      RAISE EXCEPTION 'Les frais de livraison de la boutique ne peuvent pas dépasser 20%% du prix unitaire le plus bas.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS products_shipping_fee_cap ON public.products;
CREATE TRIGGER products_shipping_fee_cap
AFTER INSERT OR UPDATE OF status,shop_id,base_price_cents,ship_mode,ship_fee_cents
ON public.products FOR EACH ROW
EXECUTE FUNCTION public.enforce_product_shipping_fee_cap_trigger();

DROP TRIGGER IF EXISTS product_variants_shipping_fee_cap ON public.product_variants;
CREATE TRIGGER product_variants_shipping_fee_cap
AFTER INSERT OR UPDATE OF product_id,price_cents
ON public.product_variants FOR EACH ROW
EXECUTE FUNCTION public.enforce_variant_shipping_fee_cap_trigger();

DROP TRIGGER IF EXISTS shop_delivery_fee_cap ON public.shop_delivery;
CREATE TRIGGER shop_delivery_fee_cap
BEFORE INSERT OR UPDATE OF shop_id,mode,fee_cents
ON public.shop_delivery FOR EACH ROW
EXECUTE FUNCTION public.enforce_shop_delivery_fee_cap_trigger();

REVOKE ALL ON FUNCTION public.assert_product_shipping_fee_cap(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enforce_product_shipping_fee_cap_trigger() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enforce_variant_shipping_fee_cap_trigger() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.enforce_shop_delivery_fee_cap_trigger() FROM PUBLIC,anon,authenticated;
