-- VAlex Intelligence personas: separate server-authoritative prices for premium model calls.
-- Existing buyer_question/seller_question prices and all customer credit balances remain unchanged.
INSERT INTO public.credit_costs (code, side, kind, label, cost_min, cost_max, active)
VALUES
  ('buyer_macy', 'buyer', 'chat', 'Assistant Pro · Macy', 4, 4, true),
  ('buyer_ulyss', 'buyer', 'chat', 'Assistant Pro expert · Ulyss', 8, 8, true),
  ('seller_macy', 'seller', 'chat', 'Assistant Boutique Pro · Macy', 4, 4, true),
  ('seller_ulyss', 'seller', 'chat', 'Assistant Boutique Pro expert · Ulyss', 8, 8, true)
ON CONFLICT (code) DO UPDATE
SET side = EXCLUDED.side, kind = EXCLUDED.kind, label = EXCLUDED.label,
    cost_min = EXCLUDED.cost_min, cost_max = EXCLUDED.cost_max, active = EXCLUDED.active;
