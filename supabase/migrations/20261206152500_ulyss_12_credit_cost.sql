-- Ulyss uses the flagship GPT-6.2 Astra-class route with a bounded output budget.
-- 12 credits per request protects VAlex's margin at the current premium token rates.
-- Existing wallet balances, packs and subscription prices are not modified.
UPDATE public.credit_costs
SET cost_min = 12, cost_max = 12,
    label = 'Assistant Pro expert · Ulyss (12 crédits)', active = true
WHERE code IN ('buyer_ulyss', 'seller_ulyss');
