-- Strengthen the public order lookup secret before any production orders exist.
-- The orders table was verified empty before deployment (0 rows, 0 pay_code values).
-- New lookup codes use 8 random decimal digits instead of 6. The separate
-- delivery/receipt code remains unchanged. Enforce uniqueness with the existing
-- unique partial index and keep the public lookup rate-limited.

CREATE OR REPLACE FUNCTION public.set_pay_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  c text;
  i integer := 0;
  b bytea;
  n bigint;
BEGIN
  IF NEW.pay_code IS NULL THEN
    LOOP
      LOOP
        b := extensions.gen_random_bytes(4);
        n :=
          get_byte(b, 0)::bigint * 16777216 +
          get_byte(b, 1)::bigint * 65536 +
          get_byte(b, 2)::bigint * 256 +
          get_byte(b, 3)::bigint;
        -- 4,200,000,000 is the largest multiple of 100,000,000
        -- below 2^32; rejection sampling avoids modulo bias.
        EXIT WHEN n < 4200000000;
      END LOOP;

      c := lpad((n % 100000000)::text, 8, '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders WHERE pay_code = c);

      i := i + 1;
      IF i > 50 THEN
        RAISE EXCEPTION 'Code de suivi indisponible, réessayez.';
      END IF;
    END LOOP;
    NEW.pay_code := c;
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.order_by_paycode(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  res jsonb;
BEGIN
  -- Three guesses per client IP in a rolling 10-minute window.
  PERFORM private.take_limit('paycode', 3, interval '10 minutes');

  IF p_code IS NULL OR p_code !~ '^[0-9]{8}$' THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'number', o.number,
    'status', o.status,
    'payment_status', o.payment_status,
    'payment_method', o.payment_method,
    'total_cents', o.total_cents,
    'shipping_cents', o.shipping_cents,
    'created_at', o.created_at,
    'shop', s.name,
    'shop_city', s.city,
    'mine', o.buyer_id = auth.uid(),
    'items', (
      SELECT COALESCE(
        jsonb_agg(jsonb_build_object(
          'title', i.title,
          'variant', i.variant_label,
          'qty', i.qty,
          'line_total_cents', i.line_total_cents,
          'image', i.image_path
        )),
        '[]'::jsonb
      )
      FROM public.order_items AS i
      WHERE i.order_id = o.id
    )
  )
  INTO res
  FROM public.orders AS o
  JOIN public.shops AS s ON s.id = o.shop_id
  WHERE o.pay_code = p_code
  LIMIT 1;

  RETURN res;
END
$function$;
