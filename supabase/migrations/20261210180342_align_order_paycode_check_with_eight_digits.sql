-- The public lookup and trigger now use 8-digit pay codes. The legacy
-- table CHECK still required 6 digits and would reject every new order.
-- The production orders table was verified empty before this correction.
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_pay_code_check;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_pay_code_check
  CHECK (pay_code IS NULL OR pay_code ~ '^[0-9]{8}$');
